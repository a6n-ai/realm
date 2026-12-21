import { memoryBus } from "@foundry/realtime/server";
import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { freshId, insertCustomer, insertUser, json, signIn, TEST_ORG } from "../../../../../test/helpers";
import { applyMigrations } from "../../../../../test/migrate";
import { getDb } from "../../../../db/client";
import { openTicket } from "../../../../lib/tickets/customer";

const API = "http://app.localhost/api/realtime";
let asha: { userId: string; cookie: string };
let ashaEmail: string;
let ashaTicket: string;
let belaTicket: string;

async function customer(name: string) {
  const email = `${name}-${freshId()}@gharka.test`;
  const userId = await insertCustomer(email);
  const customerId = `cus_${freshId()}`;
  await env.DB.prepare("insert into customers (id, organization_id, user_id, name, email, created_at, updated_at) values (?, 'org_site', ?, ?, ?, ?, ?)")
    .bind(customerId, userId, name, email, Date.now(), Date.now())
    .run();
  const opened = await openTicket(getDb(env), "org_site", customerId, userId, { subject: "Late lunch", category: "delivery", body: "Lunch came at 3pm." });
  if (!opened.ok) throw new Error(opened.code);
  return { userId, email, ticket: opened.id };
}

beforeAll(async () => {
  await applyMigrations();
  await env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_site', 'Gharka', 'gharka', ?)").bind(Date.now()).run();
  const a = await customer("asha");
  ashaTicket = a.ticket;
  belaTicket = (await customer("bela")).ticket;
  asha = { userId: a.userId, cookie: "" };
  ashaEmail = a.email;
});

// signIn polls with expect, so it cannot run in a hook.
const asAsha = async () => (asha.cookie ||= await signIn(ashaEmail));

const get = (path: string, cookie = "") => SELF.fetch(`${API}${path}`, { headers: { cookie } });
const typing = (cookie: string, body: string, origin = "http://app.localhost") =>
  SELF.fetch(`${API}/typing`, { method: "POST", headers: { ...json, cookie, origin }, body });

test("token answers 404 when realtime is not configured", async () => {
  const res = await get(`/token?channel=ticket:${ashaTicket}`, await asAsha());
  expect(res.status).toBe(404);
  expect(await res.text()).toBe("Not found");
});

test("configured token is signed for the owner only and not cached", async () => {
  Object.assign(env, { REALTIME_URL: "https://rt.test", REALTIME_SECRET: "s".repeat(40) });
  try {
    expect((await get("/token", await asAsha())).status).toBe(400);
    expect((await get(`/token?channel=ticket:${belaTicket}`, await asAsha())).status).toBe(403);
    const res = await get(`/token?channel=ticket:${ashaTicket}`, await asAsha());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ url: "https://rt.test", token: expect.any(String) });
  } finally {
    Object.assign(env, { REALTIME_URL: undefined, REALTIME_SECRET: undefined });
  }
});

test("typing refuses a body over 4096 bytes before parsing it", async () => {
  const body = JSON.stringify({ channel: `ticket:${ashaTicket}`, typing: true, pad: "x".repeat(4097) });
  expect((await typing(await asAsha(), body)).status).toBe(413);
});

test("typing refuses a channel longer than 200 characters", async () => {
  const body = JSON.stringify({ channel: `ticket:${"x".repeat(200)}`, typing: true });
  expect((await typing(await asAsha(), body)).status).toBe(400);
});

test("stream refuses a missing channel, the signed out and another customer's ticket", async () => {
  expect((await get("", await asAsha())).status).toBe(400);
  expect((await get(`?channel=ticket:${ashaTicket}`)).status).toBe(403);
  expect((await get(`?channel=ticket:${belaTicket}`, await asAsha())).status).toBe(403);
});

test("typing from another origin is refused", async () => {
  const staffEmail = `staff-${freshId()}@gharka.test`;
  await insertUser(staffEmail, "member");
  const staffCookie = await signIn(staffEmail);
  const body = JSON.stringify({ channel: `tickets:${TEST_ORG}`, typing: true });
  expect((await typing(staffCookie, body, "https://evil.example")).status).toBe(403);
  expect((await typing(staffCookie, body)).status).toBe(204);
});

test("typing refuses a bad body and another customer's ticket", async () => {
  for (const body of ["not json", "null", "{}", '{"channel":7}']) expect((await typing(await asAsha(), body)).status).toBe(400);
  expect((await typing(await asAsha(), JSON.stringify({ channel: `ticket:${belaTicket}` }))).status).toBe(403);
});

test("typing on an allowed channel publishes under the session's identity", async () => {
  const channel = `ticket:${ashaTicket}`;
  const events: unknown[] = [];
  const unsubscribe = memoryBus.subscribe(channel, (e) => events.push(e));
  const res = await typing(await asAsha(), JSON.stringify({ channel, typing: 1, userId: "usr_other", role: "staff" }));
  expect(res.status).toBe(204);
  await expect.poll(() => events).toEqual([{ type: "typing", userId: asha.userId, role: "customer", typing: true }]);
  unsubscribe();
});

test("typing and token answer 429 past the per-minute limit, keyed by the session user", async () => {
  Object.assign(env, { REALTIME_URL: "https://rt.test", REALTIME_SECRET: "s".repeat(40) });
  try {
    const cookie = await asAsha();
    const seed = (kind: string, count: number) =>
      env.DB.prepare("insert or replace into rate_limits (id, key, count, last_request) values (?, ?, ?, ?)")
        .bind(`rlm_${freshId()}`, `rt:${kind}:${asha.userId}`, count, Date.now() + 60_000)
        .run();
    await seed("typing", 120);
    await seed("token", 60);
    const channel = `ticket:${ashaTicket}`;
    expect((await typing(cookie, JSON.stringify({ channel, typing: true, userId: "usr_other" }))).status).toBe(429);
    expect((await get(`/token?channel=${channel}`, cookie)).status).toBe(429);
    expect((await get(`/token?channel=ticket:${belaTicket}`, cookie)).status).toBe(403);
  } finally {
    Object.assign(env, { REALTIME_URL: undefined, REALTIME_SECRET: undefined });
    await env.DB.prepare("delete from rate_limits where key like 'rt:%'").run();
  }
});
