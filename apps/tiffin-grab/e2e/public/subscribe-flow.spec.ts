import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { testPhone } from "../helpers/phone";
import { mailedCode, throwawayDb } from "../helpers/staff";

const MEAL = "4 Item Thali — Regular";

const FIRST_LOAD = { timeout: 90_000 };

const pill = (page: Page, d: string) => page.getByRole("button", { name: d, exact: true });
const next = (page: Page) => page.getByRole("button", { name: "Next", exact: true });
const back = (page: Page) => page.getByRole("button", { name: "Back", exact: true });
const deliveries = (page: Page, n: 3 | 5) => page.getByRole("button", { name: new RegExp(`^${n}\\s*deliveries a week`) });
const price = (page: Page, amount: string) => page.getByText(amount, { exact: true }).first();

// Signed out, /subscribe opens on the builder: diet and meal size on the first page; the email is asked at the end, in place.
async function startWizard(page: Page) {
  await page.goto("/subscribe");
  await expect(page.getByRole("radio", { name: "Non-Veg" })).toBeVisible(FIRST_LOAD);
  // The analytics question sits over the bottom bar at phone width and swallows taps on Next.
  await page.getByRole("region", { name: "Analytics question" }).getByRole("button", { name: "No" }).click({ timeout: 3_000 }).catch(() => {});
}

// The page lists the best sellers and the biggest sizes; the rest sit behind "See all sizes".
async function toBundle(page: Page) {
  await startWizard(page);
  await page.getByRole("radio", { name: "Pure Vegetarian" }).click();
  await page.getByRole("button", { name: /^See all sizes/ }).click();
  await expect(page.getByRole("button", { name: new RegExp(MEAL) })).toBeVisible();
}

// A tap before the wizard has hydrated does nothing, so press Next again until the next step is there.
async function advanceTo(page: Page, heading: string) {
  const target = page.getByRole("heading", { name: heading });
  // The seeded add-on (scripts/seed-e2e-addon.ts) opens an "Add to every tiffin?" sheet at phone width, over Next.
  const skipExtras = page.getByRole("button", { name: "Skip extras" });
  await expect(async () => {
    if (await skipExtras.isVisible()) await skipExtras.click({ timeout: 3_000 });
    if (!(await target.isVisible())) await next(page).click({ timeout: 3_000 });
    await expect(target).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

async function toSchedule(page: Page) {
  await toBundle(page);
  await page.getByRole("button", { name: new RegExp(MEAL) }).click();
  await advanceTo(page, "Tap the days you eat.");
}

async function toStart(page: Page) {
  await toSchedule(page);
  await advanceTo(page, "When do you start?");
}

async function toSavePlan(page: Page) {
  await toStart(page);
  await page.getByRole("button", { name: "Continue to checkout" }).click();
  await expect(page.getByRole("heading", { name: "Save your plan." })).toBeVisible();
}

test.describe("subscribe -> checkout journey", () => {
  test("a new customer checks out by e-Transfer, and the screenshot reaches the payment", async ({ page }) => {
    test.setTimeout(180_000);
    const stamp = Date.now();
    const email = `e2e-checkout-${stamp}@example.com`;
    // Sending a code is rate limited by caller address.
    await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.${stamp % 250}.${Math.floor(Math.random() * 250)}.9` });
    const sql = throwawayDb();
    try {
      await toSavePlan(page);
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: /^Continue( with email)?$/ }).click();
      await page.getByLabel("Full name").fill("E2E Checkout");
      await page.getByRole("button", { name: "Send my code" }).click();
      const code = page.getByLabel(/^Code sent to/);
      await expect(code).toBeVisible();
      // Typing the sixth digit submits by itself.
      await code.pressSequentially(await mailedCode(email));

      await page.waitForURL(/\/checkout/, { timeout: 30_000 });
      // The checkout paints before it hydrates, so press again until the address sheet is there.
      const sheet = page.getByRole("dialog", { name: "Delivery address" });
      await expect(async () => {
        await page.getByRole("button", { name: /^Add delivery address/ }).click({ timeout: 3_000 });
        await expect(sheet).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await sheet.getByRole("combobox", { name: "Street address" }).fill("123 Test St");
      await sheet.getByRole("textbox", { name: "City" }).fill("Toronto");
      await sheet.getByRole("textbox", { name: "Postal code" }).fill("M5H 2N2");
      await sheet.getByRole("button", { name: "Use this address" }).click();
      await expect(sheet).toBeHidden();
      await page.getByRole("textbox", { name: "Phone" }).fill(testPhone());
      await page.getByRole("button", { name: "Continue to payment" }).click();
      await expect(page.getByRole("radio", { name: /interac/i })).toBeChecked();
      await page.getByRole("button", { name: "Confirm subscription" }).click();

      const dialog = page.getByRole("dialog", { name: /by e-Transfer$/ });
      await expect(dialog).toBeVisible({ timeout: 30_000 });
      await dialog.locator('input[type="file"]').setInputFiles(path.join(__dirname, "../fixtures/payment-proof.png"));
      await dialog.getByRole("button", { name: "I've sent the payment" }).click();
      await expect(page.getByText("Submitted · we'll verify", { exact: false }).first()).toBeVisible({ timeout: 30_000 });

      const [payment] = await sql`select p.status, p.method, p.proof from payments p join orders o on o.id = p.order_id
        join users u on u.id = o.user_id where u.email = ${email}`;
      expect(payment).toMatchObject({ method: "etransfer", status: "pending_verification" });
      expect(payment!.proof).toBeTruthy();
    } finally {
      // Its deliveries would show up in the dispatch and label specs.
      await sql`delete from deliveries where order_id in (select o.id from orders o join users u on u.id = o.user_id where u.email = ${email})`;
      await sql.end();
    }
  });

  test("signed out: Continue to checkout asks for the email in place, with the plan and price above it", async ({ page }) => {
    await toSavePlan(page);
    await expect(page.getByText("Your plan", { exact: true })).toBeVisible();
    await expect(page.getByText(MEAL).first()).toBeVisible();
    await expect(price(page, "$50.00")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
  });

  test("schedule step: defaults, bounds, live count, trip preview, apply/undo tip", async ({ page }) => {
    await toSchedule(page);

    await expect(deliveries(page, 5)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Pick 3 to 5 days")).toBeVisible();
    await expect(page.getByText(/5\s*tiffins a week/).first()).toBeVisible();
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await expect(pill(page, d)).toHaveAttribute("aria-pressed", "true");
    // This meal has no weekend dish, so the weekend cannot be picked.
    await expect(page.getByText("No weekend dish with this meal.")).toBeVisible();
    for (const d of ["Sat", "Sun"]) await expect(pill(page, d)).toBeDisabled();

    await pill(page, "Thu").click();
    await pill(page, "Fri").click();
    await expect(page.getByText(/3\s*tiffins a week/).first()).toBeVisible();
    // Three is the minimum: another tap on a picked day changes nothing.
    await pill(page, "Mon").click();
    await expect(pill(page, "Mon")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/3\s*tiffins a week/).first()).toBeVisible();
    await pill(page, "Thu").click();
    await pill(page, "Fri").click();
    await expect(page.getByText(/5\s*tiffins a week/).first()).toBeVisible();

    await expect(deliveries(page, 3)).toContainText("Save 10%");
    const tip = page.getByRole("region", { name: "Fewer deliveries, lower price" });
    await expect(tip).toContainText("Select 3-day delivery to save 10% on every tiffin.");
    await tip.getByRole("button", { name: "Use this" }).click();
    await expect(page.getByText("You're getting 3-day delivery — saving 10% on every tiffin.")).toBeVisible();
    await expect(deliveries(page, 3)).toHaveAttribute("aria-pressed", "true");
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await expect(pill(page, d)).toHaveAttribute("aria-pressed", "true");
    const preview = page.getByRole("list", { name: "Delivery preview" });
    await expect(preview).toContainText(/Monday\s*2 tiffins/);
    await expect(preview).toContainText(/Wednesday\s*2 tiffins/);
    await expect(preview).toContainText(/Friday\s*1 tiffin/);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(deliveries(page, 5)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: "Fewer deliveries, lower price" })).toBeVisible();
  });

  test("choosing a delivery type never changes the eating days or the tiffin count", async ({ page }) => {
    await toSchedule(page);
    await deliveries(page, 3).click();
    await expect(deliveries(page, 3)).toHaveAttribute("aria-pressed", "true");
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await expect(pill(page, d)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/5\s*tiffins a week/).first()).toBeVisible();
    await next(page).click();
    await page.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(price(page, "$45.00")).toBeVisible();
    await expect(page.getByText("5 tiffins, 5 a week")).toBeVisible();
  });

  test("disabled Next explains what is missing on the first page", async ({ page }) => {
    await startWizard(page);
    // The first diet is picked for the visitor, so the sizes and prices show at once.
    await expect(page.getByRole("radio", { name: "Pure Vegetarian" })).toHaveAttribute("aria-checked", "true");
    await expect(next(page)).toBeDisabled();
    await expect(page.getByText("Pick a size to see your price.").first()).toBeVisible();
    await page.getByRole("button", { name: /^See all sizes/ }).click();
    await page.getByRole("button", { name: new RegExp(MEAL) }).click();
    await expect(next(page)).toBeEnabled();
  });

  test("start date is pre-filled and Continue to checkout shows the plan", async ({ page }) => {
    await toStart(page);
    await expect(page.getByText("Start date", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/\b[A-Z][a-z]{2} \d{1,2}, \d{4}\b/).first()).toBeVisible();
    await expect(page.getByText("Plan length")).toBeVisible();
    const go = page.getByRole("button", { name: "Continue to checkout" });
    await expect(go).toBeEnabled();
    await go.click();
    await expect(page.getByRole("heading", { name: "Save your plan." })).toBeVisible();
    await expect(page.getByText(MEAL).first()).toBeVisible();
    await expect(page.getByText(/5 tiffins, 5 a week, starts/)).toBeVisible();
  });

  test("Edit plan returns to the wizard with the selection intact", async ({ page }) => {
    await toSavePlan(page);
    await page.getByRole("button", { name: "Edit plan" }).first().click();
    await expect(page.getByLabel("Email")).toHaveCount(0);
    await expect(page.getByText("Plan length")).toBeVisible();
    await back(page).click();
    await expect(pill(page, "Mon")).toHaveAttribute("aria-pressed", "true");
    await back(page).click();
    await expect(page.getByRole("button", { name: new RegExp(MEAL) })).toHaveAttribute("aria-pressed", "true");
  });

  test("a checkout with no known email is impossible: a direct visit goes back to the wizard", async ({ page }) => {
    await page.goto("/checkout");
    await page.waitForURL(/\/subscribe/, FIRST_LOAD);
    await expect(page.getByRole("heading", { name: "Pick your tiffin." })).toBeVisible(FIRST_LOAD);
  });

  test("Check area sits beside the postal code field, not below it", async ({ page }) => {
    await startWizard(page);
    const field = page.getByRole("textbox", { name: "Check your area" });
    const check = page.getByRole("button", { name: "Check", exact: true });
    await expect(check).toBeVisible();
    const f = (await field.boundingBox())!;
    const c = (await check.boundingBox())!;
    expect(c.x).toBeGreaterThan(f.x + f.width - 1);
    expect(Math.abs(c.y + c.height - (f.y + f.height))).toBeLessThan(8);
  });

  test.describe("phone width", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("Back lives in the bottom bar, no horizontal overflow", async ({ page }) => {
      await toSchedule(page);
      const backs = back(page);
      await expect(backs).toHaveCount(1);
      const box = await backs.boundingBox();
      expect(box!.y).toBeGreaterThan(844 / 2);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  });
});
