import { test, expect } from "../fixtures";
import { generatedFor, headingPattern } from "../helpers/generated-routes";

// One load check per route found by scripts/capture-routes.ts (regenerate it when a page is added).
test.describe("customer generated route smoke", () => {
  for (const route of generatedFor("customer")) {
    test(`loads ${route.route} (${route.path})`, async ({ page, gotoOk, expectHealthy }) => {
      await gotoOk(page, route.path);
      const finalPath = route.path.split("?")[0];
      if (route.finalPath !== finalPath) await expect(page).toHaveURL(new RegExp(route.finalPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), { timeout: 15_000 });
      await expectHealthy(page, headingPattern(route.h1));
    });
  }
});
