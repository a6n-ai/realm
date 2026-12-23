import { env, SELF as WORKER } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { getDb } from "../src/db/client";
import { publicDish, publicDishes } from "../src/lib/catalog/public";
import { evictPublicCatalogue } from "../src/lib/catalog/public-cache";
import { siteOrgId } from "../src/lib/site-org";
import { importCatalogue, stockDishes } from "./helpers";
import { applyMigrations } from "./migrate";

// /plan and /menu read the kitchen tables.
beforeAll(applyMigrations);

// The Worker keeps a 60 s copy of these pages; drop it so each read sees what the test just wrote.
const SELF = { fetch: async (url: string) => (await (caches as unknown as { default: Cache }).default.delete(url), WORKER.fetch(url)) };
const get = async (url: string) => (await SELF.fetch(url)).text();

test("public pages render with a canonical link and set no cookie", async () => {
  for (const path of ["/", "/plans", "/plan", "/dishes", "/menu", "/about", "/privacy", "/terms"]) {
    const res = await SELF.fetch(`http://localhost${path}`);
    const html = await res.text();
    expect(res.status, path).toBe(200);
    expect(html, path).toContain('rel="canonical"');
    expect(html, path).toContain(`href="http://localhost${path}"`);
    expect(res.headers.getSetCookie(), path).toEqual([]);
    // Log-in lives on the app host, and every page links to it.
    expect(html, path).toContain('href="http://app.localhost/login"');
  }
});

test("privacy and terms say the legal text is pending", async () => {
  for (const path of ["/privacy", "/terms"]) {
    expect(await get(`http://localhost${path}`), path).toContain("Final legal text is pending");
  }
});

test("robots.txt opens the public host and closes the app host", async () => {
  const open = await get("http://localhost/robots.txt");
  expect(open).toContain("Sitemap: http://localhost/sitemap.xml");
  expect(open).not.toContain("Disallow: /");
  expect(await get("http://app.localhost/robots.txt")).toContain("Disallow: /");
});

test("the sitemap lists the public pages, on the public host only", async () => {
  const xml = await get("http://localhost/sitemap.xml");
  for (const path of ["/", "/plans", "/plan", "/dishes", "/menu", "/about", "/privacy", "/terms"]) expect(xml).toContain(`<loc>http://localhost${path}</loc>`);
  expect((await SELF.fetch("http://app.localhost/sitemap.xml")).status).toBe(404);
});

test("the plan page shows prices and the menu shows dishes, before and after the import", async () => {
  await env.DB.prepare("insert into organizations (id, name, slug, created_at) values ('org_site', 'Gharka', 'gharka', 1)").run();
  // Nothing imported: no price is made up, and an empty menu.
  expect(await get("http://localhost/plan")).toContain("Plans are not open yet");
  expect(await get("http://localhost/menu")).toContain("menu is not out yet");

  await importCatalogue("org_site");
  await stockDishes("org_site");
  // A price the written-in list does not have, so the page can only have read it from the meal sizes.
  await env.DB.prepare("update meal_sizes set base_price = 9300 where tier = 'medium' and composition_key = 'full' and plan_id = (select id from plans where key = 'balanced')").run();
  const monthly = await env.DB.prepare("select id from duration_packages where label = 'Monthly'").first<{ id: string }>();
  // Four weeks of Monday to Saturday: 24 days at 93.
  expect(await get(`http://localhost/plan?plan=balanced&portion=medium&period=${monthly!.id}&set=mon,tue,wed,thu,fri,sat&n=1`)).toContain("AED 2,232");
  // A week that is not released shows no dish, whatever the cycle says.
  await env.DB.prepare("update dishes set cycle_day = 1").run();
  expect(await get("http://localhost/menu")).toContain("menu is not out yet");
  // Release this week (Dubai time) with Chicken Curry on every day.
  const dubai = new Date(Date.now() + 4 * 3600_000);
  const monday = new Date(dubai.getTime() - ((dubai.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
  await env.DB.batch([
    env.DB.prepare("insert into menu_weeks (id, created_at, updated_at, organization_id, week_start, status, order_cutoff, released_at) values ('mnw_t', 0, 0, 'org_site', ?, 'released', 0, 0)").bind(monday),
    ...["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) =>
      env.DB.prepare(`insert into menu_items (id, created_at, updated_at, organization_id, menu_week_id, day_of_week, category_id, dish_id, is_default, position)
        select 'mni_t_${d}', 0, 0, d.organization_id, 'mnw_t', '${d}', c.id, d.id, 1, 0 from dishes d join dish_categories c on c.organization_id = d.organization_id and c.key = d.category
        where d.code = 'D01-LN-N1' and d.organization_id = 'org_site'`),
    ),
  ]);
  const menu = await get("http://localhost/menu");
  expect(menu).toContain("Chicken Curry");
  expect(menu).not.toContain("menu is not out yet");

  await env.DB.prepare("update plans set active = 0 where key = 'muscle-gain'").run();
  for (const path of ["/", "/plan"]) expect(await get(`http://localhost${path}`), path).not.toContain("Muscle Gain");
});

// Follows the test above: the catalogue is imported, Balanced Medium costs 93 and Muscle Gain is retired.
test("plan and dish pages show ingredients and prices, and nothing the kitchen keeps to itself", async () => {
  const names = async (where: string) => (await env.DB.prepare(`select name from dishes where ${where}`).first<{ name: string }>())!.name;
  const chicken = await names("code = 'D01-LN-N1'");
  await env.DB.prepare("update ingredients set menu_wording = 'bone-in chicken' where key = 'chicken'").run();

  const list = await get("http://localhost/dishes");
  expect(list).toContain(chicken);
  expect(list).toContain("bone-in chicken");
  const slug = /href="\/dishes\/(chicken[a-z0-9-]*)"/.exec(list)![1];

  const res = await SELF.fetch(`http://localhost/dishes/${slug}`);
  const dish = await res.text();
  expect(res.status).toBe(200);
  expect(dish).toContain("Ingredients in the");
  expect(dish).toContain("bone-in chicken");
  expect(dish).toContain('"@type":"MenuItem"');

  const plan = await get("http://localhost/plans/balanced");
  expect(plan).toContain("AED <!-- -->93");
  expect(plan).toContain(`href="/dishes/${slug}"`);
  expect((await get("http://localhost/plans"))).toContain('href="/plans/balanced"');
  expect(await get("http://localhost/sitemap.xml")).toContain(`<loc>http://localhost/dishes/${slug}</loc>`);

  // A card and the dish's own page add the figures up separately, so hold them to each other.
  const db = getDb(env);
  const org = (await siteOrgId(db))!;
  const card = (await publicDishes(db, org)).find((d) => d.slug === slug)!;
  const own = (await publicDish(db, org, slug))!;
  expect(card.nutrition).toEqual(Object.fromEntries(own.recipes.map((r) => [r.planKey, [r.kcal, r.protein]])));

  // A plan's page names only what is in that plan's recipe.
  await env.DB.prepare("update ingredients set menu_wording = 'vegetarian-only spice' where key = 'idli'").run();
  await env.DB.prepare("delete from recipe_lines where plan_key = 'balanced' and ingredient_id = (select id from ingredients where key = 'idli')").run();
  await evictPublicCatalogue();
  expect(await get("http://localhost/plans/vegetarian")).toContain("vegetarian-only spice");
  const balanced = (await get("http://localhost/plans/balanced")).replaceAll("<!-- -->", "");
  const breakfasts = balanced.split("Balanced breakfast</h2>")[1].split("</ul>")[0];
  expect(breakfasts).toContain("/dishes/");
  expect(breakfasts).not.toContain("vegetarian-only spice");

  for (const html of [list, dish, plan]) expect(html).not.toMatch(/buyPerKg|buy_per_kg|costAed|cost_price|gramsM|grams_m|"yield"/);

  // A retired plan, an unknown dish and a dish on no plan are all real 404s.
  expect((await SELF.fetch("http://localhost/plans/muscle-gain")).status).toBe(404);
  expect((await SELF.fetch("http://localhost/dishes/nope")).status).toBe(404);
  await env.DB.prepare("delete from dish_plans where dish_id = (select id from dishes where code = 'D01-LN-N1')").run();
  await evictPublicCatalogue();
  expect((await SELF.fetch(`http://localhost/dishes/${slug}`)).status).toBe(404);
});
