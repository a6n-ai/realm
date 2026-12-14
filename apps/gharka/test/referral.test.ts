import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { getDb } from "../src/db/client";
import { claimReferral, referralRedirect } from "../src/lib/coins/referral-cookie";
import { insertCustomer, insertOrg, signIn } from "./helpers";
import { applyMigrations } from "./migrate";

let org: string;

beforeAll(async () => {
  await applyMigrations();
  org = await insertOrg("gharka");
  await env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone, referral_code) values ('cus_ref', 1, 1, ?, 'Asha Rao', '0501111111', 'ASHAASHA')").bind(org).run();
});

const get = (url: string, cookie?: string) => SELF.fetch(url, { redirect: "manual", headers: cookie ? { cookie } : {} });
const turnOn = () =>
  env.DB.prepare("insert into app_settings (id, created_at, updated_at, organization_id, time_zone, delivery_days, cutoff_hour, referrer_coins, friend_coins) values ('set_1', 1, 1, ?, 'Asia/Dubai', '1,2,3,4,5,6', 20, 100, 50)")
    .bind(org)
    .run();

test("the share link keeps the code in a cookie and shows the welcome page", async () => {
  const res = await get("http://localhost/r/ashaasha");
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("/refer/ASHAASHA");
  expect(res.headers.get("set-cookie")).toBe("gk_ref=ASHAASHA; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax");
});

test("a bad code sets no cookie", async () => {
  const res = await get("http://localhost/r/nope");
  expect(res.headers.get("location")).toBe("/refer");
  expect(res.headers.get("set-cookie")).toBeNull();
});

test("on the real site the cookie reaches the app host too", () => {
  expect(referralRedirect("ASHAASHA", "https://gharka.a6n.ai").headers.get("set-cookie")).toContain("SameSite=Lax; Secure; Domain=gharka.a6n.ai");
});

test("the offer pages and their sitemap entry exist only while referrals pay", async () => {
  // Load the public page modules first: a redirect that ends mid-import leaves later renders hung in the test runtime.
  await (await get("http://localhost/")).text();

  for (const path of ["/refer", "/refer/ASHAASHA"]) {
    const res = await get(`http://localhost${path}`);
    expect([res.status >= 300 && res.status < 400, res.headers.get("location")]).toEqual([true, "/"]);
  }
  expect(await (await get("http://localhost/sitemap.xml")).text()).not.toContain("/refer");

  await turnOn();
  expect(await (await get("http://localhost/sitemap.xml")).text()).toContain("<loc>http://localhost/refer</loc>");
  expect(await (await get("http://localhost/refer")).text()).toContain("http://app.localhost/coins");
  expect(await (await get("http://localhost/refer/ASHAASHA")).text()).toContain("Asha invited you");
  // A code nobody has still gets the welcome, with no name.
  expect((await get("http://localhost/refer/WWWWWWWW")).status).toBe(200);
});

test("signing in with the cookie links the referral once and clears it", async () => {
  await insertCustomer("friend@example.com");
  const session = await signIn("friend@example.com");
  const res = await get("http://app.localhost/home", `${session}; gk_ref=ASHAASHA`);
  expect(res.status).toBe(200);
  expect(res.headers.get("set-cookie")).toMatch(/gk_ref=;.*Max-Age=0/);
  const rows = await env.DB.prepare("select referrer_customer_id, status from referrals").all();
  expect(rows.results).toEqual([{ referrer_customer_id: "cus_ref", status: "joined" }]);
  // Referrals are on, so home offers the coins page.
  expect(await res.text()).toContain('href="/coins"');

  const coins = await (await get("http://app.localhost/coins", session)).text();
  expect(coins).toContain("http://localhost/r/");
});

test("a failed attach is swallowed and the cookie is kept for next time", async () => {
  const broken = { run: () => Promise.reject(new Error("down")) } as unknown as ReturnType<typeof getDb>;
  expect(await claimReferral(broken, org, "cus_x", "ASHAASHA")).toBe(false);
});

test("a signed-out visitor to the coins page is asked to sign in", async () => {
  expect(await (await get("http://app.localhost/coins")).text()).toContain("Sign in to see your coins");
});
