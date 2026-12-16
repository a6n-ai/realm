import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, clearCatalogueStmts, importCatalogue, stockDishes, insertOrg, mealSizeStmts, TEST_ORG, days, dayPick, dayPeriodStmt } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createCatalogService } from "../../catalog/service";
import { publicPlans } from "../../catalog/public";
import { createOrderService } from "../../orders/service";
import { createPortionSizeService } from "../../portion-sizes/service";
import { publicOffer, publicPeriodPrices, publicQuote } from "../public";
import { quoteSchema } from "../schemas";

const owner = actorOf("usr_o", "Olive", "owner");

// Tue 8 Dec 2026, 10:00 in Dubai.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const clock = () => NOW;
const db = () => getDb(env);
const meals = ["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"];
const ALL = meals.join(",");

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from orders"),
    ...clearCatalogueStmts(),
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from discounts"),
    env.DB.prepare("delete from app_settings"),
    env.DB.prepare("delete from duration_packages"),
    dayPeriodStmt(),
    env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 0, 0)"),
  ]);
});

test("the public price is the staff price", async () => {
  await env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, kind, target_id, min_days, pct) values ('dsc_w', ?, ?, ?, 'Week', 'delivery', 'dur_day', 0, 1000)").bind(NOW, NOW, TEST_ORG).run();
  const staff = await createOrderService(db(), TEST_ORG, clock).quote("msz_full", dayPick(6), meals);
  const shown = await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", ...dayPick(6), meals }, clock);
  expect(shown?.totalAed).toBe(staff!.total / 100);
  expect(shown).toEqual({ pricePerDayAed: 90, discountAed: 54, discountLabel: "Week", discountPct: 1000, totalAed: 486, vatBps: 0, earnCoins: 0, earnAed: 0 });
});

const earn = (bps: number, value = 10) =>
  env.DB.prepare("insert into app_settings (id, created_at, updated_at, organization_id, time_zone, delivery_days, cutoff_hour, coin_value_fils, coin_earn_bps) values ('set_e', ?, ?, ?, 'Asia/Dubai', 'mon,tue,wed,thu,fri', 12, ?, ?)").bind(NOW, NOW, TEST_ORG, value, bps).run();

test("a quote says the coins its total earns once paid, rounded down, and 0 while earning is off", async () => {
  const quote = (m = meals, pick = dayPick(6)) => publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", ...pick, meals: m }, clock);
  expect((await quote())?.earnCoins).toBe(0);
  // AED 540 at 2%: 10 800 fils, 10 fils a coin.
  await earn(200);
  expect(await quote()).toMatchObject({ earnCoins: 108, earnAed: 10.8 });
  // The total after discounts, not the price before them.
  await env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, kind, target_id, min_days, pct) values ('dsc_w', ?, ?, ?, 'Week', 'delivery', 'dur_day', 0, 1000)").bind(NOW, NOW, TEST_ORG).run();
  expect((await quote())?.earnCoins).toBe(97);
  // 48600 fils holds 2314 of 5% VAT; 2% of the 46286 left is 92 coins.
  await env.DB.prepare("update app_settings set vat_bps = 500").run();
  expect(await quote()).toMatchObject({ vatBps: 500, earnCoins: 92 });
  await env.DB.prepare("update app_settings set vat_bps = 0").run();
  await env.DB.prepare("update app_settings set coin_earn_bps = 1").run();
  expect((await quote())?.earnCoins).toBe(0);
  await env.DB.prepare("update app_settings set coin_earn_bps = 0").run();
  expect((await quote())?.earnCoins).toBe(0);
});

test("each period card is priced per delivery day from the server's total", async () => {
  const pick = dayPick(6);
  const { sizes, periods } = await publicOffer(db(), TEST_ORG, clock);
  const { planKey: plan, tier: portion } = sizes.find((x) => x.id === "msz_full")!;
  // A card is priced at one of its period, and no discount is set here.
  const quoted = await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", ...pick, count: 1, meals }, clock);
  const prices = await publicPeriodPrices(db(), TEST_ORG, { plan, portion, meals: ALL, set: pick.set }, clock);
  expect(prices).toEqual({ [periods[0].id]: { perDayAed: quoted!.totalAed, savePct: 0 } });
});

test("a period card carries what picking that period saves", async () => {
  await env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, kind, target_id, min_days, pct) values ('dsc_p', ?, ?, ?, 'Daily', 'delivery', 'dur_day', 0, 500)").bind(NOW, NOW, TEST_ORG).run();
  const { sizes } = await publicOffer(db(), TEST_ORG, clock);
  const { planKey: plan, tier: portion } = sizes.find((x) => x.id === "msz_full")!;
  const prices = await publicPeriodPrices(db(), TEST_ORG, { plan, portion, meals: ALL, set: dayPick(1).set }, clock);
  expect(prices.dur_day).toEqual({ perDayAed: 85.5, savePct: 500 });
});

test("the custom card is priced at its fewest days, and a quote follows the two dates", async () => {
  await env.DB.prepare(`insert into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count, sort_order)
    values ('dur_custom', 0, 0, ?, 'Custom', 6, 'custom', ?, 1, 10)`).bind(TEST_ORG, JSON.stringify([["mon", "tue", "wed", "thu", "fri", "sat"]])).run();
  const set = "mon,tue,wed,thu,fri,sat";
  const { sizes } = await publicOffer(db(), TEST_ORG, clock);
  const { planKey: plan, tier: portion } = sizes.find((x) => x.id === "msz_full")!;
  // Six days from the first open one. No saving is promised before the dates are picked.
  expect((await publicPeriodPrices(db(), TEST_ORG, { plan, portion, meals: ALL, set }, clock)).dur_custom).toEqual({ perDayAed: 90, savePct: 0 });
  const range = { mealSizeId: "msz_full", period: "dur_custom", set, count: 1, start: "2026-12-14", meals };
  expect((await publicQuote(db(), TEST_ORG, { ...range, end: "2026-12-21" }, clock))?.totalAed).toBe(630);
  expect(await publicQuote(db(), TEST_ORG, { ...range, end: "2026-12-18" }, clock)).toBeNull();
});

test("a switched-off meal size is neither offered nor priced", async () => {
  const offer = await publicOffer(db(), TEST_ORG, clock);
  expect(offer.sizes.map((s) => s.id).sort()).toEqual(["msz_full"]);
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_off", ...dayPick(6), meals }, clock)).toBeNull();
});

test("the offer carries only the active periods", async () => {
  await env.DB.prepare(`insert into duration_packages (id, created_at, updated_at, organization_id, label, active) values ('dur_off', 0, 0, ?, 'Old', 0)`).bind(TEST_ORG).run();
  expect((await publicOffer(db(), TEST_ORG, clock)).periods.map((p) => p.id)).toEqual(["dur_day"]);
});

test("quote recomputes days on the server", async () => {
  await env.DB.prepare(`insert into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count)
    values ('dur_week', 0, 0, ?, 'Weekly', 1, 'weeks', '[["mon","tue","wed","thu","fri"]]', 4)`).bind(TEST_ORG).run();
  const pick = { mealSizeId: "msz_full", period: "dur_week", set: "mon,tue,wed,thu,fri", count: 2, meals };
  const sent = quoteSchema.parse({ ...pick, days: 1 });
  expect(sent).not.toHaveProperty("days");
  // Ten days at 90: two weeks of five.
  expect((await publicQuote(db(), TEST_ORG, sent, clock))?.totalAed).toBe(900);
  for (const bad of [{ period: "dur_x" }, { set: "mon,tue" }, { count: 5 }])
    expect(await publicQuote(db(), TEST_ORG, { ...pick, ...bad }, clock), JSON.stringify(bad)).toBeNull();
});

test("a full day shows the plan's picture from the catalogue, and no calories while its recipes add up to none", async () => {
  await env.DB.prepare("update plans set image = 'https://example.com/b.jpg' where organization_id = ? and key = 'balanced'").bind(TEST_ORG).run();
  const offer = await publicOffer(db(), TEST_ORG, clock);
  expect(offer.sizes.find((s) => s.id === "msz_full")).toMatchObject({ kcal: { [ALL]: [0, 0] } });
  expect(offer.plans).toContainEqual({ key: "balanced", image: "https://example.com/b.jpg", tagLabel: null, tagColor: null });
});

test("the offer and the public plans carry a plan's badge text and colour name, and nothing else of it", async () => {
  const plan = (await createCatalogService(db(), TEST_ORG).staffPlans()).find((p) => p.active)!;
  await env.DB.prepare("update plans set tag_label = 'Most popular', tag_color = 'amber' where id = ?").bind(plan.id).run();
  const offer = await publicOffer(db(), TEST_ORG, clock);
  expect(offer.plans.find((p) => p.key === plan.key)).toEqual({ key: plan.key, image: plan.image, tagLabel: "Most popular", tagColor: "amber" });
  expect((await publicPlans(db(), TEST_ORG, clock)).find((p) => p.key === plan.key)).toMatchObject({ tagLabel: "Most popular", tagColor: "amber" });
  await env.DB.prepare("update plans set tag_label = null, tag_color = null where id = ?").bind(plan.id).run();
  expect((await publicOffer(db(), TEST_ORG, clock)).plans.find((p) => p.key === plan.key)).toMatchObject({ tagLabel: null, tagColor: null });
});

test("fewer meals cost less, and every pick adds up its own recipes", async () => {
  expect((await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", ...dayPick(6), meals: ["lunch", "dinner"] }, clock))?.pricePerDayAed).toBe(45);
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", ...dayPick(6), meals: ["lunch"] }, clock)).toBeNull();
  const [size] = (await publicOffer(db(), TEST_ORG, clock)).sizes;
  expect(size.prices["lunch,dinner"]).toBe(45);
  // The fixture has no recipes, so no pick adds up to anything.
  expect(size.kcal["lunch,dinner"]).toEqual([0, 0]);
  expect(size.kcal[ALL]).toEqual([0, 0]);
});

test("a part day's calories are those of the picked meals only", async () => {
  const org = await insertOrg();
  await importCatalogue(org);
  await stockDishes(org);
  const [size] = (await publicOffer(db(), org, clock)).sizes;
  const { items } = (await createCatalogService(db(), org).mealSizes()).find((m) => m.id === size.id)!;
  const sum = (times: string[], end: 0 | 1) => items.filter((i) => times.includes(i.time)).reduce((t, i) => t + i.kcal[end], 0);
  const picked = ["lunch", "dinner"];
  expect(size.kcal[picked.join(",")]).toEqual([sum(picked, 0), sum(picked, 1)]);
  expect(sum(picked, 1)).toBeGreaterThan(0);
  expect(sum(picked, 1)).toBeLessThan(sum(meals, 1));
});

/** Puts a full-day meal size of balanced on sale for a portion, with the Medium's items. */
const onSale = (tier: string) =>
  env.DB.batch([
    env.DB.prepare(`insert into meal_sizes (id, created_at, updated_at, organization_id, key, name, plan_id, tier, base_price, composition_key)
      values (?, 0, 0, ?, ?, ?, 'pln_b', ?, 8000, 'full')`).bind(`msz_${tier}`, TEST_ORG, `balanced-${tier}`, tier, tier),
    env.DB.prepare(`insert into meal_size_items (id, created_at, updated_at, organization_id, meal_size_id, name, label, category, plan_id, tu_amount, sort_order, meal_time_id)
      select id || ?, 0, 0, organization_id, ?, name, label, category, plan_id, tu_amount, sort_order, meal_time_id from meal_size_items where meal_size_id = 'msz_full'`).bind(tier, `msz_${tier}`),
  ]);
const tiers = async () => (await publicOffer(db(), TEST_ORG, clock)).sizes.map((s) => s.tier);
const run = (query: string) => env.DB.prepare(query).run();

test("the offer lists only sizes the plan ticks and that are switched on, in list order", async () => {
  await onSale("small");
  await onSale("large");
  expect(await tiers()).toEqual(["small", "medium", "large"]);
  await run("update portion_sizes set sort_order = -1 where key = 'large'");
  expect(await tiers()).toEqual(["large", "small", "medium"]);
  await run("delete from plan_sizes where size_key = 'small'");
  expect(await tiers()).toEqual(["large", "medium"]);
});

test("a switched-off size is not sold even while a plan ticks it", async () => {
  await onSale("small");
  // Written past the service, which refuses this while the meal size is on sale.
  await run("update portion_sizes set active = 0 where key = 'small'");
  expect(await tiers()).toEqual(["medium"]);
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_small", ...dayPick(6), meals }, clock)).toBeNull();
});

test("a fourth size sells end to end", async () => {
  const org = await insertOrg();
  await importCatalogue(org);
  await stockDishes(org);
  const catalog = createCatalogService(db(), org);
  expect(await createPortionSizeService(db(), org).create({ name: "XL", scale: 1.3, sortOrder: 3, active: true }, owner)).toEqual({ ok: true });
  const plan = (await catalog.staffPlans()).find((p) => p.key === "balanced")!;
  const sizes = [...plan.sizes.map(({ key }) => key), "xl"];
  expect(await catalog.updatePlan({ id: plan.id, name: plan.name, sizes }, owner)).toEqual({ ok: true });
  const medium = (await catalog.mealSizes()).find((m) => m.planKey === "balanced" && m.tier === "medium")!;
  const items = medium.items.map(({ category, mealTimeId, gu }) => ({ category, mealTimeId, gu }));
  expect(await catalog.createMealSize({ name: "Balanced XL", planId: plan.id, tier: "xl", priceAed: 120, active: true, items }, owner)).toEqual({ ok: true });

  const offer = await publicOffer(db(), org, clock);
  const xl = offer.sizes.find((s) => s.planKey === "balanced" && s.tier === "xl")!;
  expect(xl).toMatchObject({ sizeName: "XL", scale: 130 });
  // Its calories are what its recipes add up to, the same sum staff see on Meal sizes.
  const row = (await catalog.mealSizes()).find((m) => m.id === xl.id)!;
  expect(row.kcalMax).toBeGreaterThan(0);
  expect(xl.kcal[ALL]).toEqual([row.kcalMin, row.kcalMax]);
  const listed = (await publicPlans(db(), org, clock)).find((p) => p.key === "balanced")!;
  expect(listed).not.toHaveProperty("protein");
  expect(listed.sizes.find((z) => z.tier === "xl")!.kcal).toEqual([row.kcalMin, row.kcalMax]);
  const week = offer.periods.find((p) => p.label === "Weekly")!;
  const pick = { mealSizeId: xl.id, period: week.id, set: "mon,tue,wed,thu,fri,sat", count: 1, meals: xl.times.map((t) => t.key) };
  expect((await publicQuote(db(), org, pick, clock))?.pricePerDayAed).toBe(120);

  await env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_xl', 0, 0, ?, 'Xl')").bind(org).run();
  const made = await createOrderService(db(), org, clock).create({ customerId: "cus_xl", mealSizeId: xl.id, meals: pick.meals, periodId: week.id, weekdays: days(1).weekdays, count: 1, startDate: "2026-12-09" }, owner);
  expect(made).toMatchObject({ ok: true });
  expect(await env.DB.prepare("select tier from orders where customer_id = 'cus_xl'").first()).toEqual({ tier: "xl" });
});
