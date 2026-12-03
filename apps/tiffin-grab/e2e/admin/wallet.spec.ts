import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";

// The wallet pages on both apps.
test.describe.configure({ mode: "serial" });

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: "Wallet" })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
}

test("wallet: /dashboard/wallet leads to the ledger, and the tabs move between its pages", async ({ page }) => {
  await page.goto("/dashboard/wallet");
  await expect(page).toHaveURL(/\/dashboard\/wallet\/ledger$/, { timeout: 30_000 });
  await open(page, "/dashboard/wallet/ledger");
  await expect(page.getByRole("heading", { name: "Ledger", exact: true })).toBeVisible();
  await expect(page.getByText("Coins earned").first()).toBeVisible();
  await page.getByRole("tab", { name: "Balances" }).or(page.getByRole("link", { name: "Balances" })).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/wallet\/balances/, { timeout: 30_000 });
  await expect(page.getByText("Coins outstanding").first()).toBeVisible({ timeout: 30_000 });
});

test("wallet give: a coin given to one customer shows in the history without a reload", async ({ page }) => {
  const memo = `parity ${randomBytes(4).toString("hex")}`;
  await open(page, "/dashboard/wallet/give");
  await expect(page.getByRole("heading", { name: "Grant history" })).toBeVisible();
  await page.getByRole("button", { name: "One customer" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Name, phone or email").fill("QA Customer");
  await dialog.getByRole("button", { name: "Search" }).click();
  await dialog.getByRole("button", { name: /QA Customer/ }).first().click();
  await dialog.getByLabel("Coins", { exact: true }).fill("1");
  await dialog.getByLabel("Memo (optional)").fill(memo);
  await dialog.getByRole("button", { name: "Give coins" }).click();
  await expect(dialog.getByText("Gave 1 coins to QA Customer.")).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole("button", { name: "Close" }).first().click();
  await expect(page.getByText(memo).first()).toBeVisible({ timeout: 30_000 });
  await open(page, "/dashboard/wallet/ledger");
  await expect(page.getByText(memo).first()).toBeVisible({ timeout: 30_000 });
});

test("wallet settings: the earn rate saves unchanged", async ({ page }) => {
  await open(page, "/dashboard/wallet/settings");
  await expect(page.getByLabel("Earn rate")).toBeVisible();
  await page.getByRole("button", { name: "Save earn rate" }).click();
  await expect(page.getByText(/paid orders earn .*% back as coins|Coin earning is off/).first()).toBeVisible({ timeout: 30_000 });
});

test("wallet referrals: a changed reward reaches the card without a reload, and goes back", async ({ page }) => {
  await open(page, "/dashboard/wallet/referrals");
  await expect(page.getByRole("heading", { name: "Referrals", exact: true }).first()).toBeVisible();
  const referrer = page.getByRole("spinbutton", { name: "Referrer gets" });
  const original = await referrer.inputValue();
  const changed = String(Number(original) + 1);
  const friend = await page.getByRole("spinbutton", { name: "Friend gets" }).inputValue();
  const card = page.getByText(new RegExp(`^${changed}%? · ${friend}%?$`));
  await referrer.fill(changed);
  await page.getByRole("button", { name: "Save rewards" }).click();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await referrer.fill(original);
  await page.getByRole("button", { name: "Save rewards" }).click();
  await expect(card).toHaveCount(0, { timeout: 30_000 });
});

test("wallet ledger: sorting a list keeps the scroll position", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await open(page, "/dashboard/wallet/ledger");
  const header = page.getByRole("columnheader", { name: /Coins/ });
  await header.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);
  await header.locator("a, button").first().click();
  // The header's sort comes from the loaded page, so this waits for the new render, not just the new URL.
  await expect(header).toHaveAttribute("aria-sort", /ascending|descending/, { timeout: 30_000 });
  await page.waitForTimeout(500);
  // A little drift is layout; a reset is the whole distance.
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(before / 2);
});

test("wallet: a customer is refused every page", async ({ browser, baseURL }) => {
  const customer = await browser.newContext({ baseURL, storageState: "e2e/.auth/customer.json" });
  for (const path of ["ledger", "balances", "give", "settings", "referrals"]) {
    const page = await customer.newPage();
    await page.goto(`/dashboard/wallet/${path}`);
    await expect(page.getByRole("heading", { level: 1, name: "Wallet" })).toHaveCount(0);
    await page.close();
  }
  await customer.close();
});
