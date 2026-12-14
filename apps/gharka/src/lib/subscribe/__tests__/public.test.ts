import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, importCatalogue, insertOrg, mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createCatalogService } from "../../catalog/service";
import { createDeliveryOptionsService } from "../../delivery-options/service";
import { createOrderService } from "../../orders/service";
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
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from discounts"),
    env.DB.prepare("delete from delivery_frequencies"),
    env.DB.prepare("delete from duration_packages"),
    ...([["small", "Small", 85, 1785], ["medium", "Medium", 100, 2100], ["large", "Large", 115, 2415]] as const).flatMap(([key, name, scale, kcal], i) => [
      env.DB.prepare("insert or ignore into portion_sizes (id, created_at, updated_at, organization_id, key, name, scale, sort_order) values (?, 0, 0, ?, ?, ?, ?, ?)").bind(`psz_${key}`, TEST_ORG, key, name, scale, i),
      env.DB.prepare("insert or ignore into plan_sizes (id, created_at, updated_at, organization_id, plan_id, size_key, kcal) values (?, 0, 0, ?, 'pln_b', ?, ?)").bind(`pls_${key}`, TEST_ORG, key, kcal),
    ]),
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

// Last in the file: the imported catalogue is left behind, under its own kitchen.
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
