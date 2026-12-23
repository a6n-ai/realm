import { expect, test } from "@playwright/test";
import path from "node:path";

// The TanStack Worker on :8788.
const START = "http://localhost:8788";
const PAGE = "/dashboard/notifications/analytics?from=0&to=4102444800000";

test.describe("notification analytics on the TanStack Worker", () => {
  test("sends a visitor without a session to login, decided by the front door", async ({ playwright }) => {
    const anonymous = await playwright.request.newContext({ storageState: { cookies: [], origins: [] } });
    const res = await anonymous.get(`${START}${PAGE}`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers().location).toBe(`${START}/login?callbackUrl=${encodeURIComponent(PAGE)}`);
  });

  test("gives a customer no data", async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: path.join(process.cwd(), "e2e/.auth/customer.json") });
    const res = await ctx.request.get(`${START}${PAGE}`, { maxRedirects: 0 });
    // The dashboard layout sends a customer to their own app before any page loads.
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
