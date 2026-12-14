import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, clearCatalogueStmts, importCatalogue, insertOrg, mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createCatalogService } from "../../catalog/service";
import { createDeliveryOptionsService } from "../../delivery-options/service";
import { createOrderService } from "../../orders/service";
import { createPortionSizeService } from "../../portion-sizes/service";
import { publicOffer, publicQuote } from "../public";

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
    env.DB.prepare("delete from delivery_frequencies"),
    env.DB.prepare("delete from duration_packages"),
    env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 0, 0)"),
    env.DB.prepare("insert into discounts (id, created_at, updated_at, organization_id, label, min_days, pct) values ('dsc_w', ?, ?, ?, 'Week', 6, 1000)").bind(NOW, NOW, TEST_ORG),
  ]);
});

test("the public price is the staff price", async () => {
  const staff = await createOrderService(db(), TEST_ORG, clock).quote("msz_full", 6, undefined, meals);
  const shown = await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", days: 6, meals }, clock);
  expect(shown?.totalAed).toBe(staff!.total / 100);
  expect(shown).toEqual({ pricePerDayAed: 90, discountAed: 54, discountLabel: "Week", totalAed: 486, vatBps: 0 });
});

test("a switched-off meal size is neither offered nor priced", async () => {
  const offer = await publicOffer(db(), TEST_ORG, clock);
  expect(offer.sizes.map((s) => s.id).sort()).toEqual(["msz_full"]);
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_off", days: 6, meals }, clock)).toBeNull();
});

test("the usual lengths are offered until the kitchen sets its own", async () => {
  expect((await publicOffer(db(), TEST_ORG, clock)).durations).toEqual([3, 6, 26, 52]);
});

test("a named duration is offered under its name", async () => {
  await createDeliveryOptionsService(db(), TEST_ORG).saveDuration({ days: 12, label: "2 weeks" }, owner);
  expect((await publicOffer(db(), TEST_ORG, clock)).durationLabels[12]).toBe("2 weeks");
});

test("a frequency is required once one is on sale, and an unknown one is refused", async () => {
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", days: 6, freq: "frq_x", meals }, clock)).toBeNull();
  await env.DB.prepare("insert into delivery_frequencies (id, created_at, updated_at, organization_id, key, name, days_per_week, weekdays) values ('frq_a', 0, 0, ?, 'a', 'A', 2, ?)")
    .bind(TEST_ORG, JSON.stringify(["mon", "tue"]))
    .run();
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", days: 6, meals }, clock)).toBeNull();
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", days: 6, freq: "frq_a", meals }, clock)).not.toBeNull();
});

test("a full day shows the plan's own calories and picture from the catalogue", async () => {
  await env.DB.prepare("update plans set image = 'https://example.com/b.jpg' where organization_id = ? and key = 'balanced'").bind(TEST_ORG).run();
  await env.DB.prepare("update plan_sizes set kcal = 2222 where plan_id = 'pln_b' and size_key = 'medium'").run();
  const offer = await publicOffer(db(), TEST_ORG, clock);
  expect(offer.sizes.find((s) => s.id === "msz_full")).toMatchObject({ kcal: { [ALL]: [2222, 2222] } });
  expect(offer.plans).toContainEqual({ key: "balanced", image: "https://example.com/b.jpg" });
});

test("fewer meals cost less, and a part day adds up its own recipes, not the plan's target", async () => {
  expect((await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", days: 6, meals: ["lunch", "dinner"] }, clock))?.pricePerDayAed).toBe(45);
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_full", days: 6, meals: ["lunch"] }, clock)).toBeNull();
  const [size] = (await publicOffer(db(), TEST_ORG, clock)).sizes;
  expect(size.prices["lunch,dinner"]).toBe(45);
  // The fixture has no recipes, so a part day adds up to nothing while the full day keeps the plan's target.
  expect(size.kcal["lunch,dinner"]).toEqual([0, 0]);
  expect(size.kcal[ALL]).toEqual([2100, 2100]);
});

test("a part day's calories are those of the picked meals only", async () => {
  const org = await insertOrg();
  await importCatalogue(org);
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
    env.DB.prepare(`insert into meal_sizes (id, created_at, updated_at, organization_id, key, name, plan_id, tier, kcal_min, kcal_max, base_price, composition_key)
      values (?, 0, 0, ?, ?, ?, 'pln_b', ?, 0, 0, 8000, 'full')`).bind(`msz_${tier}`, TEST_ORG, `balanced-${tier}`, tier, tier),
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
  expect(await publicQuote(db(), TEST_ORG, { mealSizeId: "msz_small", days: 6, meals }, clock)).toBeNull();
});

test("a fourth size sells end to end", async () => {
  const org = await insertOrg();
  await importCatalogue(org);
  const catalog = createCatalogService(db(), org);
  expect(await createPortionSizeService(db(), org).create({ name: "XL", scale: 1.3, sortOrder: 3, active: true }, owner)).toEqual({ ok: true });
  const plan = (await catalog.staffPlans()).find((p) => p.key === "balanced")!;
  const sizes = [...plan.sizes.map(({ key, kcal, protein }) => ({ key, kcal, protein })), { key: "xl", kcal: 2600, protein: null }];
  expect(await catalog.updatePlan({ id: plan.id, name: plan.name, sizes }, owner)).toEqual({ ok: true });
  const medium = (await catalog.mealSizes()).find((m) => m.planKey === "balanced" && m.tier === "medium")!;
  const items = medium.items.map(({ category, mealTimeId, gu }) => ({ category, mealTimeId, gu }));
  expect(await catalog.createMealSize({ name: "Balanced XL", planId: plan.id, tier: "xl", priceAed: 120, active: true, items }, owner)).toEqual({ ok: true });

  const offer = await publicOffer(db(), org, clock);
  const xl = offer.sizes.find((s) => s.planKey === "balanced" && s.tier === "xl")!;
  expect(xl).toMatchObject({ sizeName: "XL", scale: 130 });
  const pick = { mealSizeId: xl.id, days: 6, freq: offer.frequencies[0]?.id, meals: xl.times.map((t) => t.key) };
  expect((await publicQuote(db(), org, pick, clock))?.pricePerDayAed).toBe(120);

  await env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_xl', 0, 0, ?, 'Xl')").bind(org).run();
  const made = await createOrderService(db(), org, clock).create({ customerId: "cus_xl", mealSizeId: xl.id, meals: pick.meals, days: 6, frequencyId: pick.freq, startDate: "2026-12-09" }, owner);
  expect(made).toMatchObject({ ok: true });
  expect(await env.DB.prepare("select tier from orders where customer_id = 'cus_xl'").first()).toEqual({ tier: "xl" });
});
