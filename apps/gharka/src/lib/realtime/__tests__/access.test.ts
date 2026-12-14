import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { freshId, headersFor, insertCustomer, insertOrg, insertUser, mealSizeStmts, signIn, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { linkCustomer } from "../../subscribe/customer";
import { openTicket } from "../../tickets/customer";
import { channelAccess, whoIsAsking, type Who } from "../access";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const db = () => getDb(env);
const staff: Who = { kind: "staff", userId: "usr_s", organizationId: TEST_ORG };
let asha: Extract<Who, { kind: "customer" }>;
let bela: Extract<Who, { kind: "customer" }>;
let ashaTicket: string;

const customer = async (userId: string, name: string): Promise<Extract<Who, { kind: "customer" }>> => {
  const r = await linkCustomer(db(), TEST_ORG, { id: userId, email: `${name}@x.io`, name, emailVerified: true });
  if (!r.ok) throw new Error(r.code);
  return { kind: "customer", userId, organizationId: TEST_ORG, customerId: r.customerId };
};

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from ticket_messages"),
    env.DB.prepare("delete from tickets"),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from audit_log"),
    env.DB.prepare("delete from users"),
    ...["usr_a", "usr_b"].map((id) =>
      env.DB.prepare("insert into users (id, name, email, email_verified, status, created_at, updated_at) values (?, ?, ?, 1, 'active', ?, ?)").bind(id, id, `${id}@x.io`, NOW, NOW),
    ),
  ]);
  asha = await customer("usr_a", "asha");
  bela = await customer("usr_b", "bela");
  const opened = await openTicket(db(), TEST_ORG, asha.customerId, asha.userId, { subject: "Late lunch", category: "delivery", body: "Lunch came at 3pm." });
  if (!opened.ok) throw new Error(opened.code);
  ashaTicket = opened.id;
});

test("another customer is refused the ticket channel", async () => {
  expect(await channelAccess(db(), bela, `ticket:${ashaTicket}`)).toBeNull();
});

test("the same customer id under another organization is refused", async () => {
  expect(await channelAccess(db(), { ...asha, organizationId: "org_other" }, `ticket:${ashaTicket}`)).toBeNull();
});

test("staff of another organization are refused ticket and tickets channels", async () => {
  const other: Who = { ...staff, organizationId: await insertOrg() };
  expect(await channelAccess(db(), other, `ticket:${ashaTicket}`)).toBeNull();
  expect(await channelAccess(db(), other, `tickets:${TEST_ORG}`)).toBeNull();
});

test("a customer is refused tickets:<org> and someone else's notify", async () => {
  expect(await channelAccess(db(), asha, `tickets:${TEST_ORG}`)).toBeNull();
  expect(await channelAccess(db(), asha, `notify:${bela.userId}`)).toBeNull();
  expect(await channelAccess(db(), staff, `notify:${asha.userId}`)).toBeNull();
});

test("owner customer and same-org staff get the canonical channel and role", async () => {
  expect(await channelAccess(db(), asha, `ticket:${ashaTicket}`)).toEqual({ channel: `ticket:${ashaTicket}`, userId: "usr_a", role: "customer" });
  expect(await channelAccess(db(), asha, "notify:usr_a")).toEqual({ channel: "notify:usr_a", userId: "usr_a", role: "customer" });
  expect(await channelAccess(db(), staff, `ticket:${ashaTicket}`)).toEqual({ channel: `ticket:${ashaTicket}`, userId: "usr_s", role: "staff" });
  expect(await channelAccess(db(), staff, `tickets:${TEST_ORG}`)).toEqual({ channel: `tickets:${TEST_ORG}`, userId: "usr_s", role: "staff" });
});

test("malformed channels are refused", async () => {
  for (const c of ["", "ticket", "ticket:", "ticket:a:b", `ticket:${ashaTicket}:x`, "ticket:tkt_missing", "tickets:", "notify:", "x:y"]) {
    expect(await channelAccess(db(), staff, c)).toBeNull();
  }
});

test("whoIsAsking tells staff, a linked customer and nobody apart", async () => {
  expect(await whoIsAsking(env, new Headers())).toBeNull();

  const staffEmail = `staff-${freshId()}@gharka.test`;
  const staffId = await insertUser(staffEmail, "member");
  expect(await whoIsAsking(env, headersFor(await signIn(staffEmail)))).toEqual({ kind: "staff", userId: staffId, organizationId: TEST_ORG });

  await env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_site', 'Gharka', 'gharka', ?)").bind(NOW).run();
  const email = `cust-${freshId()}@gharka.test`;
  const userId = await insertCustomer(email);
  const headers = headersFor(await signIn(email));
  // Signed in but not linked to a customer record yet.
  expect(await whoIsAsking(env, headers)).toBeNull();
  await env.DB.prepare("insert into customers (id, organization_id, user_id, name, email, created_at, updated_at) values ('cus_site', 'org_site', ?, 'C', ?, ?, ?)").bind(userId, email, NOW, NOW).run();
  expect(await whoIsAsking(env, headers)).toEqual({ kind: "customer", userId, organizationId: "org_site", customerId: "cus_site" });
});
