import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { at, customer, order, run, seedOrg } from "../../../../test/analytics-seed";
import { TEST_ORG } from "../../../../test/helpers";
import { getDb } from "../../../db/client";
import { leadsReport } from "../leads";
import { parseScope } from "../scope";

const OTHER = "org_other";
const now = at("2026-12-27T12:00:00");
const scope = parseScope({ from: "2026-12-01", to: "2026-12-31" }, now);

let n = 0;
async function inquiry(id: string, created: string, stage: string, source: string | null, over: { plan?: string; customerId?: string } = {}, org = TEST_ORG) {
  n += 1;
  await run(
    "insert into inquiries (id, created_at, updated_at, organization_id, name, phone, source, stage, plan_interest, customer_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, at(created), at(created), org, id, `+97155${String(n).padStart(7, "0")}`, source, stage, over.plan ?? null, over.customerId ?? null,
  );
}
async function act(inquiryId: string, type: string, when: string, data: object | null = null, org = TEST_ORG) {
  n += 1;
  await run("insert into inquiry_activity (id, created_at, organization_id, inquiry_id, type, data) values (?, ?, ?, ?, ?, ?)", `iac_${n}`, at(when), org, inquiryId, type, data ? JSON.stringify(data) : null);
}
const delivery = (orderId: string, date: string, status = "scheduled", org = TEST_ORG) =>
  run("insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values (?, 1, 1, ?, ?, ?, ?, 1)", `dlv_${orderId}_${date}`, org, orderId, date, status);

beforeAll(async () => {
  await seedOrg();
  await run("insert into organizations (id, name, slug, created_at) values (?, 'Other', 'other', 1)", OTHER);
  await inquiry("a", "2026-12-02T10:00:00", "converted", "instagram", { plan: "balanced" });
  await inquiry("b", "2026-12-03T10:00:00", "lost", "instagram");
  await inquiry("c", "2026-12-31T23:59:00", "new", null);
  await inquiry("d", "2026-12-04T10:00:00", "follow_up", "website");
  await inquiry("old", "2026-11-01T10:00:00", "lost", "website");
  await inquiry("x", "2026-12-02T10:00:00", "lost", "instagram", {}, OTHER);
  await act("a", "converted", "2026-12-05T10:00:00");
  await act("b", "stage_change", "2026-12-06T10:00:00", { from: "new", to: "lost", reason: "price" });
  await act("old", "stage_change", "2026-12-07T10:00:00", { from: "new", to: "lost", reason: "food" });
  await act("x", "stage_change", "2026-12-07T10:00:00", { from: "new", to: "lost", reason: "area" }, OTHER);

  // cus_r: two plans, the first ends in range and was renewed. cus_s: one plan ending in range, not renewed (its later order was cancelled).
  await customer("cus_r");
  await customer("cus_s");
  await order("r1", "cus_r", at("2026-11-01T10:00:00"), 100);
  await order("r2", "cus_r", at("2026-12-10T10:00:00"), 100);
  await order("s1", "cus_s", at("2026-12-01T10:00:00"), 100);
  await order("s2", "cus_s", at("2026-12-02T10:00:00"), 100, { status: "cancelled" });
  await delivery("r1", "2026-12-08");
  await delivery("r2", "2027-01-20");
  await delivery("s1", "2026-12-15");
  await delivery("s1", "2027-02-01", "cancelled");
});

test("counts leads, outcomes and sources for this kitchen and range", async () => {
  const r = await leadsReport(getDb(env), TEST_ORG, scope);
  expect(r).toMatchObject({ total: 4, converted: 1, lost: 2, conversionRatePct: 25, stages: { new: 1, lost: 1, converted: 1, follow_up: 1 } });
  expect(r.sources[0]).toEqual({ key: "instagram", source: "Instagram", total: 2, converted: 1, lost: 1, conversionRatePct: 50 });
  expect(r.sources.map((s) => s.source).sort()).toEqual(["Instagram", "No source", "Website"]);
  expect(r.lostReasons).toEqual(expect.arrayContaining([{ reason: "price", n: 1 }, { reason: "food", n: 1 }]));
  expect(r.lostReasons).toHaveLength(2);
});

test("renewals by round: a later order that is not cancelled renews", async () => {
  const r = await leadsReport(getDb(env), TEST_ORG, scope);
  expect(r.rounds[0]).toEqual({ round: 1, due: 2, renewed: 1, ratePct: 50 });
  expect(r.rounds.slice(1).every((x) => x.due === 0 && x.ratePct === null)).toBe(true);
  // cus_s bought without ever being a lead; cus_r's first order was before the range.
  expect(r.direct).toBe(1);
});

test("plan interest filters leads, and an empty range has no NaN", async () => {
  expect((await leadsReport(getDb(env), TEST_ORG, { ...scope, plan: "balanced" })).total).toBe(1);
  const empty = await leadsReport(getDb(env), TEST_ORG, parseScope({ from: "2025-01-01", to: "2025-01-31" }, now));
  expect(empty).toMatchObject({ total: 0, converted: 0, lost: 0, direct: 0, conversionRatePct: null, sources: [], lostReasons: [] });
});
