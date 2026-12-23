import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, orgStmt, TEST_ORG, days } from "../../../../test/helpers";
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
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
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
  const order = { customerId, mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09", inquiryId: id };
  const res = await orders().create(order, owner);
  expect(res.ok).toBe(true);
  const i = await svc().get(id);
  expect(i?.stage).toBe("converted");
  expect(i?.orderId).toBe(res.ok ? res.id : "");
  expect(await orders().create({ ...order, startDate: "2026-12-21" }, owner)).toEqual({ ok: false, code: "already_converted" });
});

test("convert reuses a customer with the same phone", async () => {
  await env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values ('cus_x', ?, ?, ?, 'Ravi S', '+971507654321')").bind(NOW, NOW, TEST_ORG).run();
  expect(await svc().customerFor(await lead(), owner)).toEqual({ ok: true, id: "cus_x" });
});

test("leads never cross kitchens", async () => {
  const id = await lead();
  expect(await svc("org_other").get(id)).toBeNull();
  expect(await svc("org_other").customerFor(id, owner)).toEqual({ ok: false, code: "not_found" });
  expect((await svc("org_other").counts()).all).toBe(0);
});

test("the source filter narrows rows and pages, and a page past the end shows the last", async () => {
  const seed = (org: string, count: number) =>
    env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO inquiries (id, created_at, updated_at, organization_id, name, source) SELECT '${org}_' || i, i, i, '${org}', 'L' || i, 'instagram' FROM n`);
  await env.DB.batch([
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_c2', 'C2', 'c2', ?)").bind(NOW),
    seed(TEST_ORG, 26),
    seed("org_c2", 30),
    env.DB.prepare("update inquiries set source = 'whatsapp' where id = ?").bind(`${TEST_ORG}_3`),
  ]);
  expect(await svc().list({ tab: "open", page: 9 })).toMatchObject({ page: 2, pages: 2, rows: [{ name: "L1" }] });
  expect(await svc().list({ tab: "open", source: "whatsapp", page: 9 })).toMatchObject({ page: 1, pages: 1, rows: [{ name: "L3" }] });
});

test("a lead with a staff email does not turn into a customer", async () => {
  await env.DB.batch([
    orgStmt(),
    env.DB.prepare("insert or ignore into members (id, organization_id, user_id, role, created_at) values ('mem_o', ?, 'usr_o', 'owner', ?)").bind(TEST_ORG, NOW),
  ]);
  const id = await lead({ email: "o@x.io" });
  expect(await svc().customerFor(id, owner)).toEqual({ ok: false, code: "staff_email" });
});

test("an inquiry takes a size key and shows its name, and a legacy letter shows blank", async () => {
  const id = await lead({ tierInterest: "small" });
  expect((await svc().get(id))?.tierInterestName).toBe("Small");
  await env.DB.prepare("update inquiries set tier_interest = 'M' where id = ?").bind(id).run();
  expect((await svc().get(id))?.tierInterestName).toBeNull();
  expect(await svc().create({ name: "Jo", phone: "0501112222", tierInterest: "jumbo" }, owner)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().update({ id, name: "Ravi", tierInterest: "jumbo" }, owner)).toEqual({ ok: false, code: "invalid" });
});
