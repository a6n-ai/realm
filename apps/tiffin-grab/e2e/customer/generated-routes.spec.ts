import { test, expect } from "../fixtures";
import { generatedFor, headingPattern, resolveDynamicPath } from "../helpers/generated-routes";

// One load check per route found by scripts/capture-routes.ts (regenerate it when a page is added).
// A route with an id segment is loaded through a real row found on its list page.
test.describe("customer generated route smoke", () => {
  for (const route of generatedFor("customer")) {
    test(`loads ${route.route}`, async ({ page, gotoOk, expectHealthy }) => {
      // /site/[org]/x is the public page /x after the front door rewrite, so only an id after that prefix makes a route dynamic.
      if (route.route.replace("/site/[org]", "").includes("[")) {
        await gotoOk(page, await resolveDynamicPath(page, route.route));
        await expectHealthy(page);
        return;
      }
      await gotoOk(page, route.path);
      const finalPath = route.path.split("?")[0];
      if (route.finalPath !== finalPath) await expect(page).toHaveURL(new RegExp(route.finalPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), { timeout: 15_000 });
      await expectHealthy(page, headingPattern(route.h1));
    });
  }
});
