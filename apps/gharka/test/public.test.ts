import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { importCatalogue } from "./helpers";
import { applyMigrations } from "./migrate";

// /plan and /menu read the kitchen tables.
beforeAll(applyMigrations);

const get = async (url: string) => (await SELF.fetch(url)).text();

test("public pages render with a canonical link and set no cookie", async () => {
  for (const path of ["/", "/plan", "/menu", "/about", "/privacy", "/terms"]) {
    const res = await SELF.fetch(`http://localhost${path}`);
    const html = await res.text();
    expect(res.status, path).toBe(200);
    expect(html, path).toContain('rel="canonical"');
    expect(html, path).toContain(`href="http://localhost${path}"`);
    expect(res.headers.getSetCookie(), path).toEqual([]);
    expect(html, path).toContain('href="http://app.localhost/login"');
    // Log-in lives on the app host; sign-up now starts from /plan.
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
  for (const path of ["/", "/plan", "/menu", "/about", "/privacy", "/terms"]) expect(xml).toContain(`<loc>http://localhost${path}</loc>`);
  expect((await SELF.fetch("http://app.localhost/sitemap.xml")).status).toBe(404);
});

test("the plan page shows prices and the menu shows dishes, before and after the import", async () => {
  await env.DB.prepare("insert into organizations (id, name, slug, created_at) values ('org_site', 'Gharka', 'gharka', 1)").run();
  // Nothing imported: no price is made up, and an empty menu.
  expect(await get("http://localhost/plan")).toContain("Plans are not open yet");
  expect(await get("http://localhost/menu")).toContain("menu is not out yet");

  await importCatalogue("org_site");
  // A price the written-in list does not have, so the page can only have read it from the meal sizes.
  await env.DB.prepare("update meal_sizes set base_price = 9300 where tier = 'medium' and composition_key = 'full' and plan_id = (select id from plans where key = 'balanced')").run();
  expect(await get("http://localhost/plan")).toContain("AED 2,418");
  // The page opens on today's cycle day, so move the two dishes onto it.
  const day = /Day (?:<!-- -->)?(\d+)/.exec(await get("http://localhost/menu"))?.[1];
  await env.DB.prepare("update dishes set cycle_day = ?").bind(Number(day)).run();
  const menu = await get("http://localhost/menu");
  expect(menu).toContain("Chicken Curry");
  expect(menu).not.toContain("menu is not out yet");

  await env.DB.prepare("update plans set active = 0 where key = 'muscle-gain'").run();
  for (const path of ["/", "/plan"]) expect(await get(`http://localhost${path}`), path).not.toContain("Muscle Gain");
});
