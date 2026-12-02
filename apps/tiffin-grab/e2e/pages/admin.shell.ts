import type { Page, Locator } from "@playwright/test";
import { expect } from "@playwright/test";

/** Desktop DateInput (popover calendar): opens it and picks the earliest selectable day, which is `min`. */
export async function pickEarliestDate(page: Page, trigger: Locator) {
  await trigger.click();
  await page.locator('[data-slot="popover-content"] button[data-day]:not([disabled])').first().click();
}

/** Desktop DateInput (popover calendar): opens it, pages to the month of `iso` (YYYY-MM-DD) and picks that day. */
export async function pickDate(page: Page, trigger: Locator, iso: string) {
  await trigger.click();
  const popover = page.locator('[data-slot="popover-content"]');
  const day = popover.locator(`[data-slot="calendar-day"][data-value="${iso}"]`);
  for (let i = 0; i < 24 && !(await day.count()); i++) await popover.getByRole("button", { name: /next month/i }).click();
  await day.click();
}

/** Admin CRM left sidebar (desktop). */
export class AdminShell {
  constructor(readonly page: Page) {}

  private sidebar(): Locator {
    // Desktop + mobile sheet both mount; prefer the visible rail.
    return this.page.locator('[data-sidebar="sidebar"]').locator("visible=true").first();
  }

  link(name: string | RegExp): Locator {
    // A string matches the label at the start of the name: nav links append badge text ("Inquiries New activity").
    const pattern = typeof name === "string" ? new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`) : name;
    return this.sidebar().getByRole("link", { name: pattern });
  }

  async expectNav() {
    await expect(this.link("Overview")).toBeVisible();
    await expect(this.link("Inquiries")).toBeVisible();
    await expect(this.link("Settings")).toBeVisible();
  }

  async go(name: string | RegExp) {
    await this.link(name).click();
    await this.page.waitForLoadState("domcontentloaded");
  }
}

/** ResponsiveDialog / Drawer sheet used for New inquiry / order / customer. */
export class LeadSheet {
  readonly root: Locator;

  constructor(readonly page: Page) {
    this.root = page.getByRole("dialog");
  }

  async expectOpen() {
    await expect(this.root).toBeVisible();
  }

  /** Opens New inquiry from the list. The button can be clicked before the page hydrates, so click again until the sheet is there. */
  async openNewInquiry() {
    await this.page.goto("/dashboard/inquiries");
    const button = this.page.getByRole("button", { name: /new inquiry/i }).first();
    await expect(async () => {
      if (!(await this.root.isVisible())) await button.click({ timeout: 5_000 });
      await expect(this.root).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
  }

  continue() {
    return this.root.getByRole("button", { name: /continue/i });
  }

  async fillContact(opts: { name: string; email: string; phone?: string }) {
    await this.root.getByPlaceholder(/priya|e\.g\./i).first().fill(opts.name);
    await this.root.locator('input[type="email"]').fill(opts.email);
    if (opts.phone) {
      const tel = this.root.locator('input[type="tel"]').first();
      await expect(tel).toBeVisible({ timeout: 10_000 });
      await tel.click();
      await tel.fill("");
      await tel.pressSequentially(opts.phone, { delay: 20 });
      await tel.blur();
    }
  }

  addInquiry() {
    return this.root.getByRole("button", { name: /add inquiry/i });
  }
}
