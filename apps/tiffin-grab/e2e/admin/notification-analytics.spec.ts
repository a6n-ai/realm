import { test, expect } from "../fixtures";
import { expectServedByStart } from "../helpers/served-by";

test.describe("notification analytics", () => {
  test("shows the stat cards", async ({ page }) => {
    const response = await page.goto("/dashboard/notifications/analytics?from=0&to=4102444800000");
    expectServedByStart(response);
    await expect(page.getByText("Total queued").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("In flight").first()).toBeVisible();
  });
});
