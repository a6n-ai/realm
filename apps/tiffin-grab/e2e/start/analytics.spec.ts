import { expect, test } from "@playwright/test";
import path from "node:path";
import { expectNotServedByStart, expectServedByStart } from "../helpers/served-by";

// The TanStack Worker (:8788, tiffin-grab-start) next to the Next preview (:8787): same database, same session cookie.
const NEXT = "http://localhost:8787";
const START = "http://localhost:8788";
const PAGE = "/dashboard/notifications/analytics?from=0&to=4102444800000";
const total = (text: string) => /Total queued[\s\S]{0,60}?(\d[\d,]*)/.exec(text)?.[1];

test.describe("notification analytics on the TanStack Worker", () => {
  test("shows the same numbers as the Next page", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: path.join(process.cwd(), "e2e/.auth/admin.json") });
    const next = await ctx.newPage();
    expectNotServedByStart(await next.goto(`${NEXT}${PAGE}`));
    await expect(next.getByText("Total queued").first()).toBeVisible();
    const start = await ctx.newPage();
    expectServedByStart(await start.goto(`${START}${PAGE}`));
    await expect(start.getByText("Total queued").first()).toBeVisible({ timeout: 30_000 });
    const expected = total(await next.locator("body").innerText());
    expect(expected).toBeDefined();
    expect(total(await start.locator("body").innerText())).toBe(expected);
    await ctx.close();
  });

  test("sends a visitor without a session to login, decided by the front door", async ({ playwright }) => {
    const anonymous = await playwright.request.newContext({ storageState: { cookies: [], origins: [] } });
    const res = await anonymous.get(`${START}${PAGE}`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers().location).toBe(`${START}/login?callbackUrl=${encodeURIComponent(PAGE)}`);
  });

  test("gives a customer no data", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: path.join(process.cwd(), "e2e/.auth/customer.json") });
    const res = await ctx.request.get(`${START}${PAGE}`, { maxRedirects: 0 });
    // As in the Next app, the dashboard layout sends a customer to their own app before any page loads.
    expect(await res.text()).not.toContain("Total queued");
    expect(res.status()).toBe(307);
    expect(res.headers().location).toMatch(/\/me$/);
    await ctx.close();
  });

  test("refuses a cross-origin server function request", async ({ request }) => {
    const res = await request.post(`${START}/_serverFn/anything`, { headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } });
    expect(res.status()).toBe(403);
  });
});
