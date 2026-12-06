import path from "node:path";
import postgres from "postgres";
import { expect, test, type APIRequestContext, type APIResponse, type PlaywrightWorkerArgs } from "@playwright/test";
import { assertDisposableDb } from "../../db/disposable-db";
import { expectServedByStart } from "../helpers/served-by";

// Calls other services make to us. They send no Origin header, and each guards itself.
const BUILDS = { next: "http://localhost:8787", start: "http://localhost:8788" };

type Call = { name: string; path: string; method: "GET" | "POST"; headers?: Record<string, string>; data?: string; allowed: number[] };
const CALLS: Call[] = [
  { name: "a leadgen post with a bad signature", method: "POST", path: "/api/webhooks/meta/leadgen", headers: { "x-hub-signature-256": "sha256=00" }, data: JSON.stringify({ object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "444444444444444" } }] }] }), allowed: [401, 503] },
  { name: "a leadgen challenge with a wrong token", method: "GET", path: "/api/webhooks/meta/leadgen?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1", allowed: [403, 503] },
  { name: "an unsigned SES message", method: "POST", path: "/api/webhooks/ses", headers: { "content-type": "text/plain" }, data: JSON.stringify({ Type: "Notification", Message: "{}" }), allowed: [403] },
  { name: "an unsigned Stripe event", method: "POST", path: "/api/webhooks/stripe", data: "{}", allowed: [400] },
  { name: "a Stripe event with a bad signature", method: "POST", path: "/api/webhooks/stripe", headers: { "stripe-signature": "t=1,v1=00" }, data: "{}", allowed: [400, 500] },
  { name: "an audience pull without the bearer", method: "POST", path: "/api/relay/audience", data: "{}", allowed: [401] },
  { name: "an audience pull with a wrong bearer", method: "POST", path: "/api/relay/audience", headers: { authorization: "Bearer not-the-secret" }, data: "{}", allowed: [401] },
  { name: "an unsubscribe link with a bad token", method: "GET", path: "/api/unsubscribe?address=customer@tiffingrab.ca&token=bad", allowed: [200] },
  { name: "a one-click unsubscribe with a bad token", method: "POST", path: "/api/unsubscribe?address=customer@tiffingrab.ca&token=bad", data: "List-Unsubscribe=One-Click", headers: { "content-type": "application/x-www-form-urlencoded" }, allowed: [200] },
  { name: "a review unsubscribe with a bad token", method: "GET", path: "/api/review-nudge/unsubscribe?email=customer@tiffingrab.ca&token=bad", allowed: [200] },
  { name: "a Clover callback from a stranger", method: "GET", path: "/api/integrations/clover/callback?code=x&state=y", allowed: [307, 401] },
];

async function written() {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const [row] = await sql`select (select count(*) from inquiries)::int as inquiries, (select count(*) from inquiry_activities)::int as activities,
    (select count(*) from message_suppression)::int as suppressed, (select count(*) from relay_outbox)::int as relay, (select count(*) from review_nudges)::int as nudges, (select count(*) from stripe_events)::int as stripe`.finally(() => sql.end());
  return row;
}

async function send(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string, call: Call) {
  const ctx = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const res: APIResponse = await ctx.fetch(call.path, { method: call.method, headers: call.headers, data: call.data, maxRedirects: 0 });
  if (baseURL === BUILDS.start) expectServedByStart(res as never);
  const location = res.headers().location;
  const answer = { status: res.status(), location: location ? new URL(location, baseURL).pathname : null, body: res.status() === 307 ? "" : await res.text() };
  await ctx.dispose();
  return answer;
}

for (const call of CALLS) {
  test(`${call.name} is answered as on Next and writes nothing`, async ({ playwright }) => {
    const before = await written();
    const next = await send(playwright, BUILDS.next, call);
    const start = await send(playwright, BUILDS.start, call);
    expect(call.allowed).toContain(next.status);
    expect(start).toEqual(next);
    expect(await written()).toEqual(before);
  });
}

// The handler returns its own redirect, and @foundry/clover drops its state cookie while it runs.
test("a Clover callback with a stale state is turned away alike, with the same cookies", async ({ playwright }) => {
  const answers = [];
  for (const baseURL of Object.values(BUILDS)) {
    const ctx = await playwright.request.newContext({ baseURL, storageState: path.join(process.cwd(), "e2e/.auth/admin.json") });
    const res = await ctx.get("/api/integrations/clover/callback?code=x&merchant_id=m&state=stale", { maxRedirects: 0, headers: { cookie: await cookieHeader(ctx) } });
    const to = new URL(res.headers().location ?? "/", baseURL);
    answers.push({ status: res.status(), to: to.pathname + to.search, cookies: res.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie" && /clover/i.test(h.value)).map((h) => h.value.split("=")[0]).sort() });
    await ctx.dispose();
  }
  expect(answers[0]).toMatchObject({ status: 307, to: "/dashboard/settings/clover?clover=error&reason=invalid_state" });
  expect(answers[1]).toEqual(answers[0]);
});

/** The signed-in cookies plus a Clover state cookie that does not match. */
async function cookieHeader(ctx: APIRequestContext) {
  const { cookies } = await ctx.storageState();
  return [...cookies.map((c) => `${c.name}=${c.value}`), "clover_oauth_state=other"].join("; ");
}
