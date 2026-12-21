import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { ensureTestOrg, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { type CrmDb, getDb } from "../../../db/client";
import { codeEvent, renderAccountMail } from "../account";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const db = () => getDb(env);
const code = { email: "asha@x.io", vars: { code: "482910" }, action: { code: "482910" } };
const template = (event: string, subject: string, body: string) =>
  env.DB.prepare("insert into notification_templates (id, created_at, updated_at, organization_id, event, subject, body) values (?, ?, ?, ?, ?, ?, ?)").bind(`ntp_${event}`, NOW, NOW, TEST_ORG, event, subject, body);

beforeAll(applyMigrations);

beforeEach(async () => {
  await ensureTestOrg();
  await env.DB.batch([
    ...["notification_templates", "members", "customers", "users"].map((t) => env.DB.prepare(`delete from ${t}`)),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_a', 'Asha', 'asha@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, user_id, name, email) values ('cus_a', ?, ?, ?, 'usr_a', 'Asha', 'asha@x.io')").bind(NOW, NOW, TEST_ORG),
  ]);
});

test("a customer's kitchen edit is used", async () => {
  await template("sign_in_code", "Open sesame {{code}}", "Type it in.").run();
  const m = await renderAccountMail(db(), "sign_in_code", code);
  expect(m.subject).toBe("Open sesame 482910");
  expect(m.html).toContain("482910");
});

test("a team member's code mail is always the built-in text", async () => {
  await env.DB.batch([
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_t', 'Tara', 'tara@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_t', ?, 'usr_t', 'member', ?)").bind(TEST_ORG, NOW),
    template("sign_in_code", "Team code {{code}}", "Type it in."),
  ]);
  expect((await renderAccountMail(db(), "sign_in_code", { ...code, email: "tara@x.io" })).subject).toBe("Your Ghar Ka sign-in code: 482910");
});

test("a customer row made by staff for someone else's address cannot reword their code mail", async () => {
  await env.DB.batch([
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_v', 'Vic', 'vic@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_v', ?, ?, ?, 'Vic', 'vic@x.io')").bind(NOW, NOW, TEST_ORG),
    template("sign_in_code", "Pay at evil.test {{code}}", "Send money."),
  ]);
  expect((await renderAccountMail(db(), "sign_in_code", { ...code, email: "vic@x.io" })).subject).toBe("Your Ghar Ka sign-in code: 482910");
});

test("an explicit org skips the email lookup", async () => {
  await template("staff_invite", "Join us, from {{inviterName}}", "Come in.").run();
  const m = await renderAccountMail(db(), "staff_invite", { email: "nobody@x.io", org: TEST_ORG, vars: { inviterName: "Olive" }, action: { link: { href: "https://a.test/i", label: "Accept invitation" } } });
  expect(m.subject).toBe("Join us, from Olive");
  expect(m.html).toContain("https://a.test/i");
});

test("an edit that drops {{code}} still sends the code", async () => {
  await template("sign_in_code", "Hello", "x").run();
  const m = await renderAccountMail(db(), "sign_in_code", code);
  expect(m.html).toContain("482910");
  expect(m.text).toContain("482910");
});

test("no kitchen for the email: built-in text", async () => {
  await template("sign_in_code", "Edited {{code}}", "x").run();
  expect((await renderAccountMail(db(), "sign_in_code", { ...code, email: "stranger@x.io" })).subject).toBe("Your Ghar Ka sign-in code: 482910");
});

test("a template read that throws still sends the built-in mail", async () => {
  const broken = { all: () => Promise.reject(new Error("d1 down")), select: () => { throw new Error("d1 down"); } } as unknown as CrmDb;
  const m = await renderAccountMail(broken, "sign_in_code", code);
  expect(m.subject).toBe("Your Ghar Ka sign-in code: 482910");
  expect(m.html).toContain("482910");
});

test("codeEvent maps the Better Auth purposes", () => {
  expect(codeEvent("forget-password")).toBe("password_reset_code");
  expect(codeEvent("email-verification")).toBe("email_verification_code");
  expect(codeEvent("sign-in")).toBe("sign_in_code");
  expect(codeEvent()).toBe("sign_in_code");
});
