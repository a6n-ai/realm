import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createMemoryMailer } from "../../mail/memory-mailer";
import { forwardOutbox } from "../forward";
import { emailStmt } from "../outbox";
import { createTemplateService } from "../template-service";
import { DEFAULT_TEMPLATES } from "../templates";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const svc = () => createTemplateService(getDb(env), TEST_ORG, () => NOW);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    orgStmt(),
    env.DB.prepare("delete from notification_templates"),
    env.DB.prepare("delete from relay_outbox"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', 0, 0, ?, 'Asha', 'asha@x.io')").bind(TEST_ORG),
  ]);
});

test("every event is listed, and none is customised until someone saves", async () => {
  const list = await svc().list();
  expect(list.length).toBeGreaterThanOrEqual(10);
  expect(list.every((t) => !t.customised)).toBe(true);
  expect(list.find((t) => t.event === "wallet_credited")).toMatchObject({ label: "Wallet credit", category: "Wallet" });
});

test("a template starts as the built-in text, then as the saved one", async () => {
  expect(await svc().get("wallet_credited")).toMatchObject({ customised: false, template: DEFAULT_TEMPLATES.wallet_credited });
  expect(await svc().save("wallet_credited", { subject: "Credit: {{amount}}", body: "Added {{amount}}." }, owner)).toEqual({ ok: true });
  expect(await svc().save("wallet_credited", { subject: "Credit again {{amount}}", body: "More {{amount}}." }, owner)).toEqual({ ok: true });
  expect(await svc().get("wallet_credited")).toMatchObject({ customised: true, template: { subject: "Credit again {{amount}}", body: "More {{amount}}." } });
});

test("a variable the event does not have is refused, and nothing is saved", async () => {
  const res = await svc().save("wallet_credited", { subject: "Hi", body: "Your {{planName}}" }, owner);
  expect(res).toEqual({ ok: false, code: "unknown_variable", unknown: ["planName"] });
  expect((await svc().get("wallet_credited"))!.customised).toBe(false);
});

test("an event that does not exist is not found", async () => {
  expect(await svc().get("nope")).toBeNull();
  expect(await svc().save("nope", { subject: "a", body: "b" }, owner)).toMatchObject({ ok: false, code: "not_found" });
});

test("reset goes back to the built-in text", async () => {
  await svc().save("wallet_credited", { subject: "Credit", body: "Added." }, owner);
  await svc().reset("wallet_credited");
  expect((await svc().get("wallet_credited"))!.customised).toBe(false);
});

test("the sender uses the saved wording", async () => {
  await svc().save("wallet_credited", { subject: "Top-up {{amount}}", body: "Thanks {{name}}." }, owner);
  await getDb(env).run(emailStmt({ org: TEST_ORG, event: "wallet_credited", key: "k1", customerId: "cus_a", vars: { amount: 5000 }, at: NOW }));
  const mailer = createMemoryMailer();
  await forwardOutbox(getDb(env), mailer, () => NOW);
  expect(mailer.sent[0]).toMatchObject({ kind: "event", subject: "Top-up AED 50.00" });
});
test("the account emails are listed under Account, the finished-plan mail under Orders", async () => {
  const list = await svc().list();
  expect(list.filter((t) => t.category === "Account").map((t) => t.event).sort()).toEqual([
    "email_verification_code",
    "password_changed",
    "password_reset_code",
    "sign_in_code",
    "staff_invite",
    "welcome",
  ]);
  expect(list.find((t) => t.event === "order_completed")).toMatchObject({ category: "Orders" });
});
test("an account email saves and rejects a variable it does not offer", async () => {
  expect(await svc().save("sign_in_code", { subject: "Code {{code}}", body: "Type it in." }, owner)).toEqual({ ok: true });
  expect(await svc().save("sign_in_code", { subject: "Hi {{planName}}", body: "x" }, owner)).toMatchObject({ ok: false, code: "unknown_variable" });
});
