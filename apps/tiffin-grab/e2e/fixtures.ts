import { test as base, expect, type Page } from "@playwright/test";
import path from "node:path";
import { expectHealthyPage, expectNoHttpFailure } from "./helpers/assert";
import { customerCreds } from "./helpers/auth";
import { START_MARKER } from "./helpers/served-by";
import { NewOrderSheet } from "./pages/new-order.page";
import { testPhone } from "./helpers/phone";

type Fixtures = {
  /** Fails the test when a page document came from the other Worker than its project targets. */
  servedByGuard: void;
  hydratedGoto: void;
  expectHealthy: typeof expectHealthyPage;
  gotoOk: typeof expectNoHttpFailure;
  /** publicId of a fresh unpaid Stripe payment for the customer user (needs STRIPE_E2E=1 and a connected sandbox). */
  unpaidStripePayment: string;
};

/**
 * Shared fixtures — import `{ test, expect }` from here in specs.
 */
export const test = base.extend<Fixtures>({
  servedByGuard: [
    async ({ page }, use, testInfo) => {
      const wantStart = testInfo.project.name.endsWith("-start");
      const wrong: string[] = [];
      page.on("response", (res) => {
        const req = res.request();
        if (req.resourceType() !== "document" || req.frame() !== page.mainFrame()) return;
        if ((res.headers()["x-served-by"] === START_MARKER) !== wantStart) wrong.push(`${res.status()} ${res.url()}`);
      });
      await use();
      expect(wrong, wantStart ? "a page came from the Next Worker in a -start project" : "a page came from the TanStack Worker in a Next project").toEqual([]);
    },
    { auto: true },
  ],
  // The TanStack shell paints before it hydrates, and a click in that gap does nothing. A loaded runner makes the gap long,
  // so a goto to a signed-in page returns once the shell has asked for its realtime stream. Contexts a spec opens itself
  // (the customer beside the admin) need the same wait.
  hydratedGoto: [
    async ({ page, browser }, use, testInfo) => {
      if (!testInfo.project.name.endsWith("-start")) return use();
      const waitForShell = (target: Page) => {
        const goto = target.goto.bind(target);
        target.goto = async (url, options) => {
          const shell = /\/(dashboard|me)(\/|\?|$)/.test(url) ? target.waitForRequest(/\/api\/realtime\?/, { timeout: 20_000 }).catch(() => undefined) : undefined;
          const res = await goto(url, options);
          await shell;
          return res;
        };
      };
      waitForShell(page);
      const newContext = browser.newContext;
      browser.newContext = async (options) => {
        const context = await newContext.call(browser, options);
        context.on("page", waitForShell);
        return context;
      };
      await use();
      browser.newContext = newContext;
    },
    { auto: true },
  ],
  expectHealthy: async ({}, use) => {
    await use(expectHealthyPage);
  },
  gotoOk: async ({}, use) => {
    await use(expectNoHttpFailure);
  },
  unpaidStripePayment: async ({ browser }, use, testInfo) => {
    testInfo.skip(!process.env.STRIPE_E2E, "needs a connected Stripe sandbox + `stripe listen` forwarding");
    testInfo.setTimeout(180_000);
    const ctx = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: path.join(__dirname, ".auth/admin.json"),
    });
    const page = await ctx.newPage();
    try {
      const sheet = new NewOrderSheet(page);
      await sheet.open();
      await sheet.fillContact({ name: "E2E Stripe", email: customerCreds().email, phone: testPhone() });
      await sheet.fillPlan();
      await sheet.goToPage2();
      await sheet.fillNewAddress();
      await sheet.payWith(/^card$/i);
      await sheet.create();
      await sheet.expectCreated();
      await sheet.root.getByRole("button", { name: /view order/i }).click();
      await page.waitForURL(/\/dashboard\/orders\//);
      const id = (await page.getByTestId("payment-public-id").first().textContent({ timeout: 30_000 }))?.trim();
      if (!id) throw new Error("order detail did not render payment-public-id");
      await use(id);
    } finally {
      await ctx.close();
    }
  },
});

export { expect };
