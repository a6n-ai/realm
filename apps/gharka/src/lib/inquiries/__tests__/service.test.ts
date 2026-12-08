import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createOrderService } from "../../orders/service";
import { createInquirySchema } from "../schemas";
import { createInquiryService } from "../service";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const svc = (org = TEST_ORG, now = NOW) => createInquiryService(getDb(env), org, () => now);
const orders = () => createOrderService(getDb(env), TEST_ORG, () => NOW);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from inquiry_activity"),
    env.DB.prepare("delete from inquiries"),
    env.DB.prepare("delete from order_activity"),
    env.DB.prepare("delete from deliveries"),
    env.DB.prepare("delete from orders"),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from plans"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    orgStmt(),
    env.DB.prepare(`insert into plans (id, created_at, updated_at, organization_id, key, name, kcal_s, kcal_m, kcal_l, price_s, price_m, price_l)
      values ('pln_b', ?, ?, ?, 'balanced', 'Balanced', 1785, 2100, 2415, 7900, 9000, 10200)`).bind(NOW, NOW, TEST_ORG),
  ]);
});

const lead = async (over = {}) => {
  const res = await svc().create({ name: "Ravi", phone: "0507654321", source: "instagram", ...over }, owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};

test("a lead needs a name or a phone, nothing more", () => {
  expect(createInquirySchema.safeParse({}).success).toBe(false);
  expect(createInquirySchema.safeParse({ phone: "0507654321" }).success).toBe(true);
});

test("the same phone again is a reinquiry on the same lead, and reopens a lost one", async () => {
  const id = await lead();
  await svc().setStage({ id, stage: "lost", lostReason: "price" }, owner);
  expect(await svc().create({ phone: "050 765 4321" }, owner)).toEqual({ ok: true, id, reinquiry: true });
  const i = await svc().get(id);
  expect(i?.stage).toBe("new");
  expect(i?.activity.map((a) => a.type)).toEqual(["reinquiry", "stage_change", "created"]);
});

test("a call moves a new lead to contacted; lost needs a reason", async () => {
  const id = await lead();
  await svc().addNote({ id, type: "call", note: "Wants Balanced from Monday" }, owner);
  expect((await svc().get(id))?.stage).toBe("contacted");
  expect(await svc().setStage({ id, stage: "lost" }, owner)).toEqual({ ok: false, code: "invalid" });
});

test("follow-ups due today show in the due tab", async () => {
  const id = await lead();
  await svc().setStage({ id, stage: "follow_up", followUpOn: "2026-12-08" }, owner);
  expect((await svc().counts()).due).toBe(1);
  expect((await svc(TEST_ORG, Date.parse("2026-12-07T06:00:00Z")).counts()).due).toBe(0);
});

test("convert: customer from the lead, then the order marks it converted, once", async () => {
  const id = await lead();
  const cus = await svc().customerFor(id, owner);
  expect(cus.ok).toBe(true);
  const customerId = cus.ok ? cus.id : "";
  // Asking again reuses the same customer.
  expect(await svc().customerFor(id, owner)).toEqual({ ok: true, id: customerId });
  const order = { customerId, planKey: "balanced", tier: "M" as const, meals: "full", days: 6, startDate: "2026-12-09", inquiryId: id };
  const res = await orders().create(order, owner);
  expect(res.ok).toBe(true);
  const i = await svc().get(id);
  expect(i?.stage).toBe("converted");
  expect(i?.orderId).toBe(res.ok ? res.id : "");
  expect(await orders().create({ ...order, startDate: "2026-12-21" }, owner)).toEqual({ ok: false, code: "already_converted" });
});

test("convert reuses a customer with the same phone", async () => {
  await env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values ('cus_x', ?, ?, ?, 'Ravi S', '0507654321')").bind(NOW, NOW, TEST_ORG).run();
  expect(await svc().customerFor(await lead(), owner)).toEqual({ ok: true, id: "cus_x" });
});

test("leads never cross kitchens", async () => {
  const id = await lead();
  expect(await svc("org_other").get(id)).toBeNull();
  expect(await svc("org_other").customerFor(id, owner)).toEqual({ ok: false, code: "not_found" });
  expect((await svc("org_other").counts()).all).toBe(0);
});
