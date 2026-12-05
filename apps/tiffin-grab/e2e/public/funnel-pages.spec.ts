import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("subscribe and payment pages without a session", () => {
  test("a closed template says so, and the way back keeps the choice", async ({ page, context }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/subscribe?mode=healthy", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Health plans open soon" })).toBeVisible();
    await expect(page.locator('meta[name="viewport"]')).toHaveCount(1);
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
    await page.getByRole("link", { name: "Indian tiffins" }).or(page.getByRole("button", { name: "Indian tiffins" })).click();
    await expect(page.getByRole("heading", { name: "Pick your tiffin." })).toBeVisible();
    // Next keeps the layout it already drew, so only the TanStack build repaints the colours without a reload.
    if (test.info().project.name.endsWith("-start")) await expect(page.locator("[data-mode]").first()).toHaveAttribute("data-mode", "tiffin");
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "tg_mode")?.value).toBe("tiffin");
    expect(errors).toEqual([]);
  });

  test("a bad unsubscribe link says the same thing and names nobody", async ({ page }) => {
    await page.goto("/unsubscribe?address=someone%40example.com&token=nope");
    await expect(page.getByRole("heading", { name: "You\u2019re unsubscribed" }).or(page.getByRole("heading", { name: "You're unsubscribed" }))).toBeVisible();
    await expect(page.locator("main")).not.toContainText("someone@example.com");
  });

  test("a forged resubscribe link is refused when pressed, and a bare one at once", async ({ page }) => {
    await page.goto("/resubscribe");
    await expect(page.getByRole("heading", { name: "This link is not valid" })).toBeVisible();
    await page.goto("/resubscribe?address=someone%40example.com&token=nope", { waitUntil: "networkidle" });
    await page.locator("main").getByRole("button").click();
    await expect(page.getByText("This link is not valid. Ask us for a new one.")).toBeVisible();
  });

  test("activation sends a visitor without a session to sign in, keeping the order", async ({ page }) => {
    await page.goto("/activate/SUB-NOSUCH");
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Factivate%2FSUB-NOSUCH/);
  });
});
