import { test, expect } from "../fixtures";
import type { Page } from "@playwright/test";

// Settings pages of plan 3c: each loads and saves one change, on the Next preview and on the TanStack Worker.
test.describe.configure({ mode: "serial" });

async function hydrated(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30_000 });
  // Realtime polling never goes idle; a short settle is enough for the forms to hydrate.
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
}

test("lead sources: a new source is listed after it is added", async ({ page }) => {
  const stamp = `${Date.now()}`.slice(-7);
  await hydrated(page, "/dashboard/settings/lead-sources", "Lead sources");
  await page.getByRole("button", { name: "Add source" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Label").fill(`E2E source ${stamp}`);
  await dialog.getByLabel("Key").fill(`e2e_${stamp}`);
  await dialog.getByRole("button", { name: /^(add|save|create)/i }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  // Without a reload: the write refreshes the page's data.
  await expect(page.getByText(`E2E source ${stamp}`).first()).toBeVisible({ timeout: 30_000 });
});

test("public website FAQ: a question can be added and retired", async ({ page }) => {
  const question = `E2E question ${Date.now()}`;
  await hydrated(page, "/dashboard/settings/public-website/faq", "FAQ");
  await page.getByRole("button", { name: "Add FAQ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question").fill(question);
  await dialog.getByLabel("Answer").fill("e2e answer");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const row = page.locator("li, tr, div").filter({ hasText: question }).filter({ has: page.getByRole("button") }).last();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.getByRole("button").first().click();
  await page.getByRole("dialog").getByRole("button", { name: /retire/i }).click();
  await expect(page.getByText("FAQ retired")).toBeVisible({ timeout: 30_000 });
});

test("owner assignment: the order strategy saves", async ({ page }) => {
  const path = "/dashboard/settings/owner-assignment?entity=order";
  await hydrated(page, path, "Owner assignment");
  const radios = () => page.getByRole("radio");
  const checked = async () => (await radios().evaluateAll((els) => els.findIndex((e) => e.getAttribute("aria-checked") === "true" || (e as HTMLInputElement).checked)));
  const before = await checked();
  expect(before).toBeGreaterThanOrEqual(0);
  for (const want of [before === 0 ? 1 : 0, before]) {
    await radios().nth(want).click({ force: true });
    const [answer] = await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && !r.url().includes("/api/"), { timeout: 30_000 }), page.getByRole("button", { name: /^save/i }).first().click()]);
    expect(answer.ok()).toBe(true);
    await hydrated(page, path, "Owner assignment");
    expect(await checked()).toBe(want);
  }
});
