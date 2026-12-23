import { expect, test } from "@playwright/test";
import { expectServedByStart } from "../helpers/served-by";

// The scheduled jobs' addresses on the TanStack Worker: the bearer is the whole guard.
const BOTH = ["complete-plans", "meal-fill", "mint-rep-coupons", "notifications", "optimoroute-sync", "public-site", "pull-completions", "renewal-reminders", "review-nudge"];
const CALLS = [...BOTH.flatMap((job) => [["GET", job], ["POST", job]]), ["POST", "optimo-events"]] as [string, string][];

test.use({ baseURL: "http://localhost:8788", storageState: { cookies: [], origins: [] } });

test("every cron address refuses a caller without the bearer, or with a wrong one", async ({ request }) => {
  for (const [method, job] of CALLS) {
    for (const headers of [{}, { authorization: "Bearer not-the-secret" }] as Record<string, string>[]) {
      const res = await request.fetch(`/api/cron/${job}`, { method, headers });
      expectServedByStart(res as never);
      expect(res.status(), `${method} ${job}`).toBe(401);
    }
  }
});

test("the site refresh runs for the holder of the bearer", async ({ request }) => {
  const res = await request.get("/api/cron/public-site", { headers: { authorization: `Bearer ${process.env.E2E_CRON_SECRET}` } });
  expectServedByStart(res as never);
  expect(await res.json()).toMatchObject({ ok: true });
  expect(res.status()).toBe(200);
});

test("health answers without a session and is never kept", async ({ request }) => {
  const res = await request.get("/api/health");
  expectServedByStart(res as never);
  expect(await res.json()).toEqual({ ok: true });
  expect(res.headers()["cache-control"]).toBe("no-store");
});
