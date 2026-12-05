import { expect, test } from "@playwright/test";
import { failures, openHydrated } from "../helpers/hydrated";
import { PLAN_START, addDays } from "../helpers/plan-dates";
import { slowPageData } from "../helpers/slow-actions";

test.describe("customer deliveries home and menu", () => {
  test("keeps the page while the week in the address changes under slow data, with an action in the link", async ({ page }) => {
    const errors = failures(page);
    // The third seeded week: no spec moves it.
    const monday = addDays(PLAN_START, 14);
    await openHydrated(page, `/me?week=${monday}&trip=${monday}&action=move`);
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await slowPageData(page, 600);
    const next = page.getByRole("button", { name: /next week/i }).or(page.getByRole("link", { name: /next week/i })).first();
    await next.click();
    await expect(page).toHaveURL(/week=\d{4}-\d{2}-\d{2}/, { timeout: 20_000 });
    await expect(sheet).toBeHidden();
    expect(errors).toEqual([]);
  });

  test("shows the weekly menu or says none is released", async ({ page }) => {
    const errors = failures(page);
    await openHydrated(page, "/me/menu");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("menu");
    expect(errors).toEqual([]);
  });

  test("opens the full renew stepper and takes the first step", async ({ page }) => {
    const errors = failures(page);
    await openHydrated(page, "/me/renew?full=1");
    const step = page.getByRole("heading", { level: 2 }).first();
    await expect(step).toHaveText(/pick your tiffin/i);
    await page.getByRole("button", { name: /per tiffin/ }).first().click();
    const next = page.getByRole("button", { name: "Next", exact: true });
    await expect(next).toBeEnabled();
    await next.click();
    await expect(step).not.toHaveText(/pick your tiffin/i);
    expect(errors).toEqual([]);
  });
});
