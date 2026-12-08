import { test, expect } from "../fixtures";
import { generatedFor, headingPattern, resolveDynamicPath } from "../helpers/generated-routes";

// One load check per route found by scripts/capture-routes.ts (regenerate it when a page is added).
// A route with an id segment is loaded through a real row found on its list page.
test.describe("admin generated route smoke", () => {
  for (const route of generatedFor("admin")) {
    test(`loads ${route.route}`, async ({ page, gotoOk, expectHealthy }) => {
      // /site/[org]/x is the public page /x after the front door rewrite, so only an id after that prefix makes a route dynamic.
      if (route.route.replace("/site/[org]", "").includes("[")) {
        await gotoOk(page, await resolveDynamicPath(page, route.route));
        await expectHealthy(page);
        return;
      }
      // A route recorded as the not-found page: Next streams it with a 200, TanStack answers a real 404.
      if (route.h1?.startsWith("This tiffin went to the wrong door")) expect([200, 404]).toContain((await page.goto(route.path))?.status());
      else await gotoOk(page, route.path);
      const finalPath = route.path.split("?")[0];
      if (route.finalPath !== finalPath) await expect(page).toHaveURL(new RegExp(route.finalPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), { timeout: 15_000 });
      await expectHealthy(page, headingPattern(route.h1));
    });
  }
});
