import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createMealTimeService } from "../service";

const svc = () => createMealTimeService(getDb(env), TEST_ORG);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([...mealSizeStmts(0), env.DB.prepare("delete from kitchen_settings")]);
});

test("lists the kitchen's meal times in order, switched-off ones too", async () => {
  await env.DB.prepare("update meal_times set active = 0, price_multiplier = 120 where key = 'lunch'").run();
  const times = await svc().list();
  expect(times.map((t) => t.key)).toEqual(["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"]);
  expect(times[2]).toEqual({ id: "mtm_lunch", key: "lunch", label: "Lunch", icon: null, main: true, sortOrder: 2, active: false, multiplier: 120 });
});

test("the fixed daily cost is packaging, delivery and labour in fils; missing is 0", async () => {
  expect(await svc().fixedFils()).toBe(0);
  await env.DB.prepare("insert into kitchen_settings (id, created_at, updated_at, organization_id, data) values ('kst_1', 0, 0, ?, ?)")
    .bind(TEST_ORG, JSON.stringify({ packagingPerDay: 5.5, deliveryPerDay: 10, tierS: 0.85 })).run();
  expect(await svc().fixedFils()).toBe(1550);
});
