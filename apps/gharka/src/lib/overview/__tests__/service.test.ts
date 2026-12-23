import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOverviewService } from "../service";

// 02:00 on 1 December in Dubai, still November in UTC.
const NOW = Date.parse("2026-11-30T22:00:00Z");

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("delete from inquiries"), orgStmt()]);
});

const glance = (permissions: Parameters<ReturnType<typeof createOverviewService>["glance"]>[0]) =>
  createOverviewService(getDb(env), TEST_ORG, () => NOW).glance(permissions);

test("a figure the viewer may not read is null", async () => {
  expect(await glance([])).toEqual({ today: "2026-12-01", orders: null, leads: null, collectedThisMonthAed: null });
});

test("an empty business reads as zeroes", async () => {
  expect(await glance(["order:read", "inquiry:read", "payment:read"])).toEqual({
    today: "2026-12-01",
    orders: { deliveriesToday: 0, activePlans: 0, endingSoon: 0, unpaid: 0 },
    leads: { open: 0, due: 0 },
    collectedThisMonthAed: 0,
  });
});
