import { test, expect } from "../fixtures";
import type { Locator, Page } from "@playwright/test";

// Each page reads, saves one change and puts it back. Runs on the Next preview and on the TanStack Worker.
test.describe.configure({ mode: "serial" });

const field = (page: Page, label: string) => page.locator("div").filter({ has: page.locator("label", { hasText: label }) }).last().locator("input").first();

async function hydrated(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30_000 });
  // Realtime polling never goes idle; a short settle is enough for the forms to hydrate.
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
}

/** Types a new value, saves, reloads and expects it to have stuck; then restores the old one the same way. */
async function saveAndRestore(page: Page, path: string, heading: string, input: () => Locator, next: (old: string) => string) {
  await hydrated(page, path, heading);
  const old = await input().inputValue();
  for (const value of [next(old), old]) {
    await input().fill(value);
    // Some forms toast, some only refresh: the save is done when its POST has answered.
    const [answer] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && !r.url().includes("/api/"), { timeout: 30_000 }), page.getByRole("button", { name: /^save/i }).first().click()]);
    expect(answer.ok()).toBe(true);
    await hydrated(page, path, heading);
    await expect(input()).toHaveValue(value);
  }
}

test("cutoff settings: shows the cutoff now and offers a change", async ({ page }) => {
  await hydrated(page, "/dashboard/settings/cutoff", "Cutoff");
  await expect(page.getByText(/^\d{1,2}:00 (am|pm)$/).first()).toBeVisible();
  await page.getByRole("button", { name: "Change cutoff" }).click();
  await expect(page.getByRole("heading", { name: "Change cutoff" })).toBeVisible();
});

test("costing: a cost assumption saves", async ({ page }) => {
  await saveAndRestore(page, "/dashboard/settings/costing", "Costing", () => field(page, "Driver / tiffin"), (old) => String(Number(old || 0) + 1));
});

test("meal types: a title prefix saves", async ({ page }) => {
  await saveAndRestore(page, "/dashboard/settings/meal-types", "Meal types", () => field(page, "Title prefix"), (old) => `${old} e2e`);
});

test("OptimoRoute: the load switch saves", async ({ page }) => {
  const path = "/dashboard/settings/optimoroute";
  await hydrated(page, path, "OptimoRoute");
  const toggle = () => page.getByRole("switch", { name: "Send tiffin count as load" });
  const before = await toggle().getAttribute("aria-checked");
  for (const want of [before === "true" ? "false" : "true", before!]) {
    await toggle().click();
    await expect(toggle()).toBeEnabled({ timeout: 30_000 });
    await hydrated(page, path, "OptimoRoute");
    await expect(toggle()).toHaveAttribute("aria-checked", want);
  }
});
