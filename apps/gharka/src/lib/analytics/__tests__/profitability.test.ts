import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { at, customer, order, payment, run, seedOrg } from "../../../../test/analytics-seed";
import { actorOf, TEST_ORG } from "../../../../test/helpers";
import { getDb } from "../../../db/client";
import { overviewReport } from "../overview";
import { profitabilityReport, saveMonthlyCosts, spread } from "../profitability";
import { parseScope } from "../scope";

const NOW = at("2026-12-10T12:00:00");
const scope = parseScope({ from: "2026-12-01", to: "2026-12-31" }, NOW);
const report = () => profitabilityReport(getDb(env), TEST_ORG, scope, { names: true });

const delivery = (orderId: string, date: string, status = "scheduled") =>
  run("insert into deliveries (id, created_at, updated_at, organization_id, order_id, date, status, cutoff_at) values (?, 1, 1, ?, ?, ?, ?, 1)", `dlv_${orderId}_${date}`, TEST_ORG, orderId, date, status);
const row = (table: string, id: string, cols: Record<string, string | number>) => {
  const all = { id, created_at: 1, updated_at: 1, organization_id: TEST_ORG, ...cols };
  return run(`insert into ${table} (${Object.keys(all).map((k) => `"${k}"`).join(",")}) values (${Object.keys(all).map(() => "?").join(",")})`, ...Object.values(all));
};

beforeAll(async () => {
  await seedOrg();
  await row("plans", "pln_b", { key: "balanced", name: "Balanced" });
  await row("dish_categories", "slt_l", { key: "lunch", label: "Lunch", enabled: 1, tu_unit_size: 100 });
  await row("meal_times", "mtm_l", { key: "lunch", label: "Lunch" });
  await row("meal_sizes", "msz_1", { key: "m", name: "Medium", plan_id: "pln_b", tier: "medium", base_price: 1000 });
  await row("meal_size_items", "msi_1", { meal_size_id: "msz_1", name: "Lunch", category: "lunch", plan_id: "pln_b", tu_amount: 100 });
  // AED 10 a kg, no cooking loss: 200 g is AED 2.
  await row("ingredients", "ing_1", { key: "rice", name: "Rice", group: "grain", veg: 1, kcal: 1, protein: 1, carbs: 1, fat: 1, fibre: 1, buy_per_kg: 1000, yield: 1000 });
  for (const [id, name] of [["dsh_rice", "Jeera Rice"], ["dsh_raw", "Mystery Curry"]] as const) {
    await row("dishes", id, { code: id, cycle_day: 1, slot: "L", option: "V1", name, veg: 1, category: "lunch" });
    await row("dish_plans", `dpl_${id}`, { dish_id: id, plan_id: "pln_b" });
  }
  await row("recipe_lines", "rcl_1", { dish_id: "dsh_rice", plan_key: "balanced", role: "main", ingredient_id: "ing_1", grams_s: 2000, grams_m: 2000, grams_l: 2000 });
  await row("menu_weeks", "mnw_1", { week_start: "2026-11-30", status: "released", order_cutoff: 1 });
  await row("menu_items", "mni_1", { menu_week_id: "mnw_1", day_of_week: "tue", category_id: "slt_l", dish_id: "dsh_rice", is_default: 1 });
  await row("menu_items", "mni_2", { menu_week_id: "mnw_1", day_of_week: "wed", category_id: "slt_l", dish_id: "dsh_raw", is_default: 1 });
  await row("kitchen_settings", "kst_1", { data: JSON.stringify({ packagingPerDay: 4, deliveryPerDay: 5, labourPerDay: 1, marketingPerMonth: 3100, wastePct: 0.05 }) });

  const sized = { meal_size_id: "msz_1", meals: "lunch" };
  await customer("cus_a");
  await customer("cus_b");
  // Paid: AED 100 ex VAT a day over three days; the last is still to come.
  await order("ord_paid", "cus_a", at("2026-11-20T10:00:00"), 31500, { ...sized, days: 3 });
  await payment("pay_1", "ord_paid", "cus_a", 31500, at("2026-11-20T10:00:00"));
  for (const d of ["2026-12-01", "2026-12-02", "2026-12-20"]) await delivery("ord_paid", d);
  await delivery("ord_paid", "2026-12-03", "paused");
  // The same customer, the same day, not paid.
  await order("ord_unpaid", "cus_a", at("2026-11-21T10:00:00"), 10500, { ...sized, days: 1, payment_status: "unpaid" });
  await delivery("ord_unpaid", "2026-12-01");
  // Half refunded.
  await order("ord_half", "cus_b", at("2026-11-22T10:00:00"), 10500, { ...sized, days: 1 });
  await payment("pay_2", "ord_half", "cus_b", 10500, at("2026-11-22T10:00:00"), { refunded: 5250 });
  await delivery("ord_half", "2026-12-01");
});

test("revenue is earned by delivery day and only as far as it is paid", async () => {
  const r = await report();
  expect(r.kpis).toMatchObject({ revenue: 250, unpaid: 150, list: 400 });
  expect(r.days.find((d) => d.day === "2026-12-01")).toMatchObject({ revenue: 150, unpaid: 150 });
  expect(r.days.at(-1)!.day).toBe("2026-12-10");
});

test("packaging, delivery and labour apply once per customer per day", async () => {
  const r = await report();
  // cus_a on the 1st and 2nd, cus_b on the 1st: three deliveries although there are four order days.
  expect(r.kpis.deliveries).toBe(3);
  expect(r.costParts).toEqual([
    { label: "Food", value: 6 },
    { label: "Packaging", value: 12 },
    { label: "Delivery", value: 15 },
    { label: "Labour", value: 3 },
    { label: "Marketing", value: 1000 },
    { label: "Salaries", value: 0 },
    { label: "Other", value: 0 },
  ]);
  expect(r.kpis).toMatchObject({ costs: 1036, profit: -786, perDelivery: -262 });
});

test("a dish with no recipe is counted and named", async () => {
  const r = await report();
  expect(r.warnings).toEqual({ noRecipe: [{ name: "Mystery Curry", meals: 1 }], noDish: 0 });
});

test("orders by week add up to the gross profit", async () => {
  const [week] = (await report()).weeks;
  expect(week).toMatchObject({ week: "2026-11-30", orders: 3, deliveries: 3, revenue: 250, costs: 36, profit: 214 });
  expect(week!.rows.reduce((s, o) => s + o.profit, 0)).toBeCloseTo(214, 2);
});

test("an empty range has no NaN", async () => {
  const r = await profitabilityReport(getDb(env), TEST_ORG, parseScope({ from: "2025-01-01", to: "2025-01-31" }, NOW), { names: true });
  expect(r.kpis).toMatchObject({ revenue: 0, profit: -3100, marginPct: null, perDelivery: null, deliveries: 0 });
  const future = await profitabilityReport(getDb(env), TEST_ORG, parseScope({ from: "2027-01-01", to: "2027-01-31" }, NOW), { names: true });
  expect(future.kpis).toMatchObject({ revenue: 0, costs: 0, profit: 0, marginPct: null });
  expect(JSON.stringify([r, future])).not.toMatch(/NaN|Infinity/);
});

test("spread keeps the exact total across uneven days", () => {
  const out = spread(Array(31).fill(1000 / 31));
  expect(Math.round(out.reduce((s, n) => s + n, 0) * 100) / 100).toBe(1000);
});

test("Overview shows the same net profit, day by day", async () => {
  const o = await overviewReport(getDb(env), TEST_ORG, scope);
  const r = await report();
  expect(o.netProfit).toBe(r.kpis.profit);
  expect(o.scorecard!.find((s) => s.day === "2026-12-01")!.profit).toBe(r.days[0]!.profit);
});

test("saving monthly costs keeps the other settings", async () => {
  await run("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 1, 1)");
  await saveMonthlyCosts(getDb(env), TEST_ORG, { marketingPerMonth: 100, salariesPerMonth: 200, otherPerMonth: 0 }, actorOf("usr_o", "Olive", "owner"));
  const saved = await env.DB.prepare("select data from kitchen_settings").first<{ data: string }>();
  expect(JSON.parse(saved!.data)).toEqual({ packagingPerDay: 4, deliveryPerDay: 5, labourPerDay: 1, marketingPerMonth: 100, wastePct: 0.05, salariesPerMonth: 200, otherPerMonth: 0 });
});
