import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { toPublicPromos } from "../public";
import { savePromotionSchema } from "../schemas";
import { createPromotionService } from "../service";

const owner = actorOf("usr_o", "Olive", "owner");
let clock = 1;
const svc = () => createPromotionService(getDb(env), TEST_ORG, () => clock++);
const input = (over: object) => savePromotionSchema.parse({ title: "Eid offer", ctaLabel: "Claim", placements: ["bar"], ...over });

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("delete from promotions"), orgStmt()]);
});

test("links must be site paths or https, and a placement is required", () => {
  expect(savePromotionSchema.safeParse({ title: "a", ctaLabel: "b", placements: [] }).success).toBe(false);
  expect(savePromotionSchema.safeParse({ title: "a", ctaLabel: "b", placements: ["bar"], ctaHref: "javascript:alert(1)" }).success).toBe(false);
  expect(savePromotionSchema.safeParse({ title: "a", ctaLabel: "b", placements: ["bar"], ctaHref: "//evil.com" }).success).toBe(false);
  expect(input({ ctaHref: "/plan", blurb: "" })).toMatchObject({ ctaHref: "/plan", blurb: null });
});

test("a saved promotion reaches the public placements between its dates, by priority", async () => {
  await svc().save(input({ title: "Low", placements: ["bar", "section"], priority: 1 }), owner);
  await svc().save(input({ title: "High", placements: ["bar", "popup", "section"], priority: 5, endsOn: "2026-12-20" }), owner);
  await svc().save(input({ title: "Later", placements: ["sticker"], startsOn: "2026-12-25" }), owner);
  const promos = toPublicPromos(await svc().live("2026-12-13"));
  expect(promos.bar?.title).toBe("High");
  expect(promos.popup?.title).toBe("High");
  expect(promos.sections.map((p) => p.title)).toEqual(["High", "Low"]);
  expect(promos.sticker).toBeNull();
  expect(promos.bar).toMatchObject({ href: "/plan", badge: "High", endsLabel: "Ends Sun 20 Dec" });
  expect(toPublicPromos(await svc().live("2026-12-25")).sticker?.title).toBe("Later");
});

test("switching one off takes it off the site, and edits stay inside the organisation", async () => {
  const res = await svc().save(input({}), owner);
  if (!res.ok) throw new Error("save failed");
  await svc().setActive(res.id, false, owner);
  expect(await svc().live("2026-12-13")).toEqual([]);
  expect(await createPromotionService(getDb(env), "org_other").setActive(res.id, true, owner)).toEqual({ ok: false, code: "not_found" });
});
