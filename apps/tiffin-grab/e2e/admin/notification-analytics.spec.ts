import { test, expect } from "../fixtures";
import { expectNotServedByStart, expectServedByStart } from "../helpers/served-by";

// Runs on the Next preview (admin project) and on the TanStack Worker (admin-start project): same page, same numbers.
test.describe("notification analytics", () => {
  test("shows the stat cards from the same service on either Worker", async ({ page }, testInfo) => {
    const response = await page.goto("/dashboard/notifications/analytics?from=0&to=4102444800000");
    if (testInfo.project.name.endsWith("-start")) expectServedByStart(response);
    else expectNotServedByStart(response);
    await expect(page.getByText("Total queued").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("In flight").first()).toBeVisible();
  });
});
