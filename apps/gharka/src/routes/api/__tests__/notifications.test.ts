import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { freshId, insertCustomer, signIn } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import type { Mailer } from "../../../lib/mail/mailer";
import { sendAnnouncement } from "../../../lib/notify/announce";

const API = "http://app.localhost/api/notifications";
const ORG = "org_site";
let cookie: string;
let email: string;
let customerId: string;

type Feed = { items: { publicId: string; title: string; readAt: number | null }[]; unread: number };
const call = (method: string, body?: unknown) => SELF.fetch(API, { method, headers: { cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const feed = async () => (await (await call("GET")).json()) as Feed;
const send = (title: string, opts: { now?: number; email?: boolean } = {}) =>
  sendAnnouncement(getDb(env), opts.email ? ({} as Mailer) : null, ORG, { title, body: "Body", link: null, days: null, email: opts.email ?? false }, opts.now);

beforeAll(async () => {
  await applyMigrations();
  await env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values (?, 'Gharka', 'gharka', ?)").bind(ORG, Date.now()).run();
  email = `bell-${freshId()}@gharka.test`;
  const userId = await insertCustomer(email);
  customerId = `cus_${freshId()}`;
  await env.DB.prepare("insert into customers (id, organization_id, user_id, name, email, created_at, updated_at) values (?, ?, ?, 'Bell', ?, ?, ?)")
    .bind(customerId, ORG, userId, email, Date.now(), Date.now())
    .run();
});

test("the feed refuses a request with no session", async () => {
  expect((await SELF.fetch(API)).status).toBe(401);
});

test("an announcement reaches an account that existed, is marked read, then archived", async () => {
  cookie = await signIn(email);
  await send("Closed Friday", { now: Date.now() + 60_000 });
  const first = await feed();
  expect(first.items.map((i) => i.title)).toEqual(["Closed Friday"]);
  expect(first.unread).toBe(1);

  const id = first.items[0]!.publicId;
  expect(await (await call("POST", { publicIds: [id] })).json()).toEqual({ marked: 1 });
  expect((await feed()).unread).toBe(0);
  expect(await (await call("DELETE", { publicIds: [id] })).json()).toEqual({ cleared: 1, archived: 1 });
  expect((await feed()).items).toHaveLength(0);
});

test("an announcement made before the account existed is not shown", async () => {
  await send("Old news", { now: Date.now() - 3_600_000 });
  expect((await feed()).items).toHaveLength(0);
});

test("an email announcement queues one email per customer with an address, once", async () => {
  const before = Number((await env.DB.prepare("select count(*) n from relay_outbox where event = 'announcement'").first<{ n: number }>())!.n);
  const r = await send("Sale", { email: true, now: Date.now() + 60_000 });
  expect(r).toMatchObject({ bell: true });
  const after = Number((await env.DB.prepare("select count(*) n from relay_outbox where event = 'announcement'").first<{ n: number }>())!.n);
  expect(after - before).toBe(r.emails);
  expect(r.emails).toBeGreaterThan(0);
});
