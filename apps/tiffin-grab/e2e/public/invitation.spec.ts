import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("invitation and password pages without a session", () => {
  test("shows the same refusal for a dead invitation and names nobody", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const complete = await page.request.get("/accept-invitation/inv_nosuch/complete", { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(complete.status());
    expect(complete.headers().location).toContain("/accept-invitation/inv_nosuch?error=invitation");
    await page.goto("/accept-invitation/inv_nosuch?error=invitation", { waitUntil: "networkidle" });
    await expect(page.getByText("This invitation is no longer valid.", { exact: false })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("@");
    expect(errors).toEqual([]);
  });

  test("sends a visitor without a session to sign in", async ({ page }) => {
    for (const path of ["/set-password", "/no-access"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});
