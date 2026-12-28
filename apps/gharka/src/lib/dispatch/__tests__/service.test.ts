import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { importCatalogue, orgStmt, stockDishes, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createMenuService } from "../../menu/service";
import { createDispatchService, withoutCustomers } from "../service";

// Monday 7 December 2026 in Dubai; the delivery is on Tuesday.
const TUESDAY = "2026-12-08";
const NOW = Date.parse("2026-12-06T20:30:00Z");
const run = (query: string, ...args: unknown[]) => env.DB.prepare(query).bind(...args).run();
const day = () => createDispatchService(getDb(env), TEST_ORG, () => NOW).day(TUESDAY);

beforeAll(async () => {
  await applyMigrations();
  await orgStmt().run();
  await importCatalogue(TEST_ORG);
  await stockDishes(TEST_ORG);
  // The kitchen only serves a dish with a recipe for the plan.
  await run(
    `insert into recipe_lines (id, created_at, updated_at, organization_id, dish_id, plan_key, role, ingredient_id, grams_s, grams_m, grams_l)
     select 'rcl_' || d.id, 1, 1, d.organization_id, d.id, 'balanced', 'C', (select id from ingredients where key = 'idli'), 850, 1000, 1150 from dishes d where d.id like 'dsh_stock_%'`,
  );
  await run("insert into customers (id, created_at, updated_at, organization_id, name, phone, dietary) values ('cus_a', 1, 1, ?, 'Asha', '+971500000001', 'No nuts')", TEST_ORG);
  await run(
    `insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, meals, days, start_date, price_per_day, total, meal_size_id, address_text, delivery_slot, notes)
     values ('ord_a', 1, 1, ?, 'cus_a', 'balanced', 'medium', 'lunch,dinner', 1, ?, 1, 1, (select id from meal_sizes where key = 'balanced-medium-full'), 'Villa 1', '07:00-09:00', 'Call Omar at the gate')`,
    TEST_ORG, TUESDAY,
  );
  await run("insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values ('dlv_a', 1, 1, ?, 'ord_a', ?, 'scheduled', 1)", TEST_ORG, TUESDAY);
});

test("a stop carries its kitchen details, and its dishes once the week is released", async () => {
  const before = await day();
  expect(before.routes[0].stops).toMatchObject([{ customerName: "Asha", sizeName: "Medium", deliverySlot: "07:00-09:00", dietary: "No nuts", items: [] }]);

  await run(
    "insert into menu_weeks (id, created_at, updated_at, organization_id, week_start, food_category, status, order_cutoff, released_at) values ('mwk_a', 1, 1, ?, '2026-12-07', 'tiffin', 'released', 1, 1)",
    TEST_ORG,
  );
  await run(
    `insert into menu_items (id, created_at, updated_at, organization_id, menu_week_id, day_of_week, category_id, dish_id)
     select 'mit_' || d.id, 1, 1, d.organization_id, 'mwk_a', 'tue', c.id, d.id from dishes d JOIN dish_categories c ON c.organization_id = d.organization_id AND c.key = d.category where d.id like 'dsh_stock_%'`,
  );
  const cooked = (await createMenuService(getDb(env), TEST_ORG, () => NOW).dayList(TUESDAY)).rows;
  expect(cooked.length).toBeGreaterThan(0);
  expect((await day()).routes[0].stops[0].items).toEqual(cooked.map((r) => ({ label: r.categoryLabel, code: r.code, dish: r.dishName, grams: r.grams })));
});

test("without customer:read no customer detail leaves the server", async () => {
  const hidden = withoutCustomers(await day());
  expect(hidden.customers).toBe(false);
  expect(hidden.routes[0].stops[0]).toMatchObject({ customerName: null, phone: null, address: null, instructions: null, notes: null, dietary: null });
  expect(JSON.stringify(hidden)).not.toMatch(/Asha|971500000001|Villa 1|No nuts|Omar/);
});
