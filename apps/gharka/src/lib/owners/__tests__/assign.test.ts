import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createInquiryService } from "../../inquiries/service";
import { createLeadSourceService } from "../../lead-sources/service";
import { pickAssignee } from "../assign";
import { createOwnerService } from "../service";

const NOW = Date.parse("2026-12-10T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const owners = (roll = 0) => createOwnerService(getDb(env), TEST_ORG, () => NOW, () => roll);
const sources = () => createLeadSourceService(getDb(env), TEST_ORG, () => NOW);
const inquiries = () => createInquiryService(getDb(env), TEST_ORG, () => NOW);
const team = [{ userId: "usr_a", weight: 1 }, { userId: "usr_b", weight: 3 }];

beforeAll(applyMigrations);

beforeEach(async () => {
  const user = (id: string, status = "active") =>
    env.DB.prepare("insert into users (id, name, email, status, password_set, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)").bind(id, id, `${id}@x.io`, status, id === "usr_new" ? 0 : 1, NOW, NOW);
  const member = (userId: string) => env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values (?, ?, ?, 'member', ?)").bind(`mem_${userId}`, TEST_ORG, userId, NOW);
  await env.DB.batch([
    ...["inquiry_activity", "inquiries", "owner_rules", "lead_sources", "members", "users"].map((t) => env.DB.prepare(`delete from ${t}`)),
    orgStmt(),
    ...["usr_o", "usr_a", "usr_b"].map((id) => user(id)),
    user("usr_off", "inactive"),
    user("usr_out"),
    user("usr_new"),
    ...["usr_o", "usr_a", "usr_b", "usr_off", "usr_new"].map(member),
  ]);
});

const ownerOf = async (phone: string, source?: string) => {
  const res = await inquiries().create({ phone, source }, owner);
  if (!res.ok) throw new Error(res.code);
  return (await env.DB.prepare("select owner_id from inquiries where id = ?").bind(res.id).first<{ owner_id: string }>())?.owner_id;
};

test("the three strategies", () => {
  expect(pickAssignee("creator", team, null, 0)).toBeNull();
  expect(pickAssignee("round_robin", [], null, 0)).toBeNull();
  expect(pickAssignee("round_robin", team, "usr_a", 0)).toBe("usr_b");
  expect(pickAssignee("round_robin", team, "usr_b", 0)).toBe("usr_a");
  // The last pick has since left the pool: the turn moves on from where it was.
  expect(pickAssignee("round_robin", team, "usr_ab", 0)).toBe("usr_b");
  expect(pickAssignee("percentage", team, null, 0.2)).toBe("usr_a");
  expect(pickAssignee("percentage", team, null, 0.3)).toBe("usr_b");
});

test("with no rule the creator keeps the lead; round robin takes turns", async () => {
  expect(await ownerOf("0501111111")).toBe("usr_o");
  expect(await owners().save({ scope: "inquiry", strategy: "round_robin", members: team }, owner)).toEqual({ ok: true });
  expect([await ownerOf("0502222222"), await ownerOf("0503333333"), await ownerOf("0504444444")]).toEqual(["usr_a", "usr_b", "usr_a"]);
});

test("a source rule wins over the rule for all leads", async () => {
  await owners().save({ scope: "inquiry", strategy: "round_robin", members: [{ userId: "usr_a", weight: 1 }] }, owner);
  await owners().save({ scope: "inquiry:instagram", strategy: "round_robin", members: [{ userId: "usr_b", weight: 1 }] }, owner);
  expect(await ownerOf("0505555555", "instagram")).toBe("usr_b");
  expect(await ownerOf("0506666666", "website")).toBe("usr_a");
});

test("only active members of this organisation can own work", async () => {
  expect(await owners().save({ scope: "inquiry", strategy: "round_robin", members: [{ userId: "usr_out", weight: 1 }] }, owner)).toEqual({ ok: false, code: "invalid" });
  await owners().save({ scope: "inquiry", strategy: "round_robin", members: [{ userId: "usr_a", weight: 1 }] }, owner);
  await env.DB.prepare("delete from members where user_id = 'usr_a'").run();
  expect(await ownerOf("0507777777")).toBe("usr_o");
});

test("someone still to accept their invite is not offered", async () => {
  expect((await owners().staff()).map((s) => s.id).sort()).toEqual(["usr_a", "usr_b", "usr_o"]);
});

test("a name with no Latin letters still makes a source", async () => {
  const res = await sources().save({ name: "انستغرام", active: true }, owner);
  expect(res).toEqual({ ok: true, key: expect.stringMatching(/^src-[0-9a-f]{8}$/) });
});

test("the built-in sources stand until the first edit writes them", async () => {
  expect((await sources().list()).map((s) => s.key)).toContain("walk-in");
  expect(await sources().save({ name: "Food festival", active: true }, owner)).toEqual({ ok: true, key: "food-festival" });
  expect(await sources().list()).toHaveLength(7);
  expect(await sources().save({ name: "food festival", active: true }, owner)).toEqual({ ok: false, code: "duplicate" });
});

test("a switched-off source is refused on new leads and kept on old ones", async () => {
  const res = await inquiries().create({ phone: "0508888888", source: "instagram" }, owner);
  if (!res.ok) throw new Error(res.code);
  await sources().save({ key: "instagram", name: "Instagram", active: false }, owner);
  expect(await inquiries().create({ phone: "0509999999", source: "instagram" }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await inquiries().create({ phone: "0509999999", source: "made-up" }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await inquiries().update({ id: res.id, phone: "0508888888", source: "instagram" }, owner)).toEqual({ ok: true, id: res.id });
});
