import path from "node:path";
import { expect, test, type PlaywrightWorkerArgs } from "@playwright/test";
import { apiSignIn, type Creds } from "../helpers/auth";
import { NEXT_URL, START_URL } from "../helpers/parity";
import { expectServedByStart } from "../helpers/served-by";
import { plainStaff, throwawayDb } from "../helpers/staff";

// The notification desk's addresses on the TanStack Worker. Nothing is sent and nobody is imported.
const auth = (name: string) => path.join(process.cwd(), "e2e/.auth", `${name}.json`);
type Call = { method: "GET" | "POST"; path: string; data?: object };
const GUARDED: Call[] = [
  { method: "GET", path: "/api/notifications/campaigns" },
  { method: "POST", path: "/api/notifications/contact-lists", data: { name: "e2e refused" } },
  { method: "GET", path: "/api/notifications/unsubscribed/export" },
];

async function statuses(playwright: PlaywrightWorkerArgs["playwright"], who: "stranger" | "customer" | Creds, calls: Call[]) {
  const out: Record<string, number[]> = {};
  for (const baseURL of [NEXT_URL, START_URL]) {
    const signedIn = who === "customer" ? auth("customer") : { cookies: [], origins: [] };
    const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.9`;
    const ctx = await playwright.request.newContext({ baseURL, storageState: signedIn, extraHTTPHeaders: { origin: baseURL, "cf-connecting-ip": ip } });
    if (typeof who === "object") await apiSignIn(ctx, who);
    for (const call of calls) {
      const res = await ctx.fetch(call.path, { method: call.method, data: call.data, maxRedirects: 0 });
      if (baseURL === START_URL) expectServedByStart(res as never);
      (out[`${call.method} ${call.path}`] ??= []).push(res.status());
    }
    await ctx.dispose();
  }
  return out;
}

async function written() {
  const sql = throwawayDb();
  // Not the outbox: signing the staff account in queues its own new-sign-in alert.
  const [row] = await sql`select (select count(*) from contact_list)::int as lists, (select count(*) from campaign)::int as campaigns`.finally(() => sql.end());
  return row;
}

test("a stranger, a customer and staff without the permission are refused alike, and nothing is written", async ({ playwright }) => {
  const before = await written();
  for (const who of ["stranger", "customer", await plainStaff()] as const) {
    for (const [call, [next, start]] of Object.entries(await statuses(playwright, who, GUARDED))) {
      const name = `${typeof who === "string" ? who : "staff"}: ${call}`;
      expect([401, 403], name).toContain(next);
      expect(start, name).toBe(next);
    }
  }
  expect(await written()).toEqual(before);
});

test("the admin reads the bell feed and the campaign list on both builds", async ({ playwright }) => {
  for (const baseURL of [NEXT_URL, START_URL]) {
    const ctx = await playwright.request.newContext({ baseURL, storageState: auth("admin") });
    for (const url of ["/api/notifications", "/api/notifications/campaigns", "/api/notifications/templates", "/api/notifications/contact-lists"]) {
      expect((await ctx.get(url)).status(), `${baseURL}${url}`).toBe(200);
    }
    await ctx.dispose();
  }
});

// The page arrives with the feed already in it; a tab coming back after a minute asks the address again.
test("the dashboard bell refreshes its feed from the address", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: START_URL, storageState: auth("admin") });
  const page = await context.newPage();
  await page.clock.install();
  await page.goto("/dashboard");
  const asked: number[] = [];
  page.on("response", (r) => void (new URL(r.url()).pathname === "/api/notifications" && r.request().method() === "GET" && asked.push(r.status())));
  // A focus before the page hydrates is lost, so age the feed and focus until it asks.
  await expect(async () => {
    await page.clock.fastForward(61_000);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect(asked[0]).toBe(200);
  }).toPass({ timeout: 30_000 });
  await context.close();
});
