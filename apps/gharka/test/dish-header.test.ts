import { beforeAll, expect, test } from "vitest";
import { SELF } from "cloudflare:test";
import { ensureTestOrg, importCatalogue, insertUser, signIn } from "./helpers";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations);

const page = async (path: string, cookie: string) => {
  const res = await SELF.fetch(`http://app.localhost${path}`, { headers: { cookie } });
  expect(res.status).toBe(200);
  return res.text();
};
const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

test("a dish page is titled by the dish, with crumbs back to where it was opened from", async () => {
  await importCatalogue(await ensureTestOrg());
  await insertUser("dish-owner@example.com", "owner");
  const cookie = await signIn("dish-owner@example.com");

  const fromList = text(await page("/staff/kitchen/dishes/D01-LN-N1?from=dishes", cookie));
  expect(fromList).toContain("|Dashboard|/|Catalog|/|Dishes &amp; Categories|/|Chicken Curry|");
  expect(fromList).not.toContain("Back to dishes");

  const html = await page("/staff/kitchen/dishes/D01-LN-N1?from=dishes", cookie);
  expect(html).toMatch(/<h1[^>]*>[\s\S]*Chicken Curry[\s\S]*<\/h1>/);
  expect(html).not.toMatch(/<h1[^>]*>Dishes &amp; Categories<\/h1>/);
  expect(html).toContain('href="/staff/kitchen/catalog/dishes"');

  const fromWeek = text(await page("/staff/kitchen/dishes/D01-LN-N1", cookie));
  expect(fromWeek).toContain("|Dashboard|/|Kitchen|/|Weekly menus|/|Chicken Curry|");
});
