import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ensureTestOrg, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { readDetails, saveDetails } from "../service";

const actor = actorOf("usr_ro", "R", "owner");
const input = { name: "Acme", phone: "+971 (4) 555-0100", email: "hi@acme.io", address: "1 Marina Walk", city: "Dubai" };
const empty = { phone: "", email: "", address: "", city: "" };

const row = (id = TEST_ORG) =>
  env.DB.prepare("select name, metadata from organizations where id = ?").bind(id).first<{ name: string; metadata: string | null }>();
const setMetadata = (metadata: string | null) =>
  env.DB.prepare("update organizations set name = 'Acme', metadata = ? where id = ?").bind(metadata, TEST_ORG).run();

beforeAll(async () => {
  await applyMigrations();
  await ensureTestOrg();
  await env.DB.prepare("insert or ignore into users (id, name, email, role, status, created_at, updated_at) values ('usr_ro', 'R', 'ro@x.io', 'user', 'active', 1, 1)").run();
});

beforeEach(async () => {
  await setMetadata(null);
});

test("saves and reads the five fields", async () => {
  expect(await readDetails(getDb(env), TEST_ORG)).toEqual({ name: "Acme", ...empty });
  const padded = { name: "  Acme   Kitchen  ", phone: ` ${input.phone} `, email: ` ${input.email} `, address: ` ${input.address} `, city: " Dubai " };
  expect(await saveDetails(getDb(env), actor, padded)).toEqual({ ok: true });
  expect(await readDetails(getDb(env), TEST_ORG)).toEqual({ ...input, name: "Acme Kitchen" });
  expect((await row())?.name).toBe("Acme Kitchen");
  const log = await env.DB.prepare("select data from audit_log where action = 'organization.rename' and actor_id = 'usr_ro' and target = ?")
    .bind(TEST_ORG)
    .first<{ data: string }>();
  expect(JSON.parse(log!.data)).toEqual({ ...input, name: "Acme Kitchen" });
  // Clearing a field stores it as empty.
  expect(await saveDetails(getDb(env), actor, { ...input, ...empty })).toEqual({ ok: true });
  expect(await readDetails(getDb(env), TEST_ORG)).toEqual({ name: "Acme", ...empty });
});

test("keeps an unknown metadata key", async () => {
  await setMetadata(JSON.stringify({ plan: { tier: 2 }, city: "Sharjah" }));
  expect(await saveDetails(getDb(env), actor, input)).toEqual({ ok: true });
  expect(JSON.parse((await row())!.metadata!)).toEqual({ plan: { tier: 2 }, phone: input.phone, email: input.email, address: input.address, city: "Dubai" });
});

test("invalid stored JSON does not block saving", async () => {
  for (const bad of ["{not json", "null", "[1]", '{"phone":5}']) {
    await setMetadata(bad);
    expect(await readDetails(getDb(env), TEST_ORG)).toEqual({ name: "Acme", ...empty });
    expect(await saveDetails(getDb(env), actor, input)).toEqual({ ok: true });
    expect(await readDetails(getDb(env), TEST_ORG)).toEqual(input);
  }
});

test("bad email or phone is refused", async () => {
  const bad = [
    { email: "not-an-email" },
    { email: `${"a".repeat(60)}@${"b".repeat(57)}.io` },
    { phone: "call me" },
    { phone: "1".repeat(31) },
    { name: " " },
    { name: "x".repeat(81) },
    { address: "x".repeat(201) },
    { city: "x".repeat(81) },
  ];
  for (const patch of bad) expect(await saveDetails(getDb(env), actor, { ...input, ...patch })).toEqual({ ok: false, code: "invalid" });
  expect(await row()).toEqual({ name: "Acme", metadata: null });
});

test("another organisation is untouched", async () => {
  await env.DB.prepare("insert or ignore into organizations (id, name, slug, metadata, created_at) values ('org_other', 'Other', 'other', '{\"city\":\"Ajman\"}', 1)").run();
  expect(await saveDetails(getDb(env), actor, input)).toEqual({ ok: true });
  expect(await row("org_other")).toEqual({ name: "Other", metadata: '{"city":"Ajman"}' });
});
