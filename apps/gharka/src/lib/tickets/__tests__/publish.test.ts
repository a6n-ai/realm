import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { publishTicketChange } from "../../realtime/bus";
import { linkCustomer } from "../../subscribe/customer";
import { openTicket } from "../customer";
import { MESSAGE_CHANGE, publishIf } from "../publish";
import type { MessageKind } from "../schemas";
import { createTicketService } from "../service";

vi.mock("../../realtime/bus", () => ({ publishTicketChange: vi.fn(async () => {}) }));

const NOW = Date.parse("2026-12-08T06:00:00Z");
const db = () => getDb(env);
const asha = { id: "usr_a", email: "asha@x.io", name: "Asha", emailVerified: true };
const staff = { userId: "usr_s", name: "Staff", organizationId: TEST_ORG, role: "owner", permissions: [] } as never;
const defer = vi.fn();

beforeAll(applyMigrations);
beforeEach(async () => {
  vi.clearAllMocks();
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from ticket_messages"),
    env.DB.prepare("delete from tickets"),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from audit_log"),
    env.DB.prepare("delete from users"),
    ...[asha, { id: "usr_s", name: "Staff", email: "s@x.io" }].map((u) =>
      env.DB.prepare("insert into users (id, name, email, email_verified, status, created_at, updated_at) values (?, ?, ?, 1, 'active', ?, ?)").bind(u.id, u.name, u.email, NOW, NOW),
    ),
  ]);
});

const ticket = async () => {
  const me = await linkCustomer(db(), TEST_ORG, asha);
  if (!me.ok) throw new Error(me.code);
  const res = await openTicket(db(), TEST_ORG, me.customerId, asha.id, { subject: "Late lunch", category: "delivery", body: "Lunch came at 3pm." }, () => NOW);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};

const say = async (id: string, kind: MessageKind) => {
  const res = await createTicketService(db(), TEST_ORG).addMessage({ id, kind, body: "Hello" }, staff);
  return publishIf(env, db(), defer, res, MESSAGE_CHANGE[kind], id);
};

test.each([
  ["note", "note"],
  ["reply", "staff_reply"],
  ["customer", "customer_said"],
] as const)("a %s publishes %s for the ticket, not the new message", async (kind, change) => {
  const id = await ticket();
  expect((await say(id, kind)).ok).toBe(true);
  expect(publishTicketChange).toHaveBeenCalledExactlyOnceWith(env, expect.anything(), change, id);
  expect(defer).toHaveBeenCalledOnce();
});

test("a refused write publishes nothing", async () => {
  const id = await ticket();
  await createTicketService(db(), TEST_ORG).update({ id, status: "resolved" }, staff);
  expect(await say(id, "reply")).toEqual({ ok: false, code: "ticket_closed" });
  expect(publishTicketChange).not.toHaveBeenCalled();
  expect(defer).not.toHaveBeenCalled();
});

test("a created ticket publishes under the id the write returned", () => {
  publishIf(env, db(), defer, { ok: true, id: "tkt_new" }, "customer_said", null);
  expect(publishTicketChange).toHaveBeenCalledExactlyOnceWith(env, expect.anything(), "customer_said", "tkt_new");
});
