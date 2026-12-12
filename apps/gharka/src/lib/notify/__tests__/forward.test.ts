import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createMemoryMailer } from "../../mail/memory-mailer";
import { forwardOutbox } from "../forward";
import { emailStmt } from "../outbox";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const db = () => getDb(env);
const queue = (key: string, customerId = "cus_a") =>
  db().run(emailStmt({ org: TEST_ORG, event: "wallet_credited", key, customerId, vars: { amount: 5000 }, at: NOW }));
const rows = () => db().all<{ status: string; attempts: number; next_attempt_at: number; recipient_email: string }>(sql`SELECT status, attempts, next_attempt_at, recipient_email FROM relay_outbox`);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    orgStmt(),
    env.DB.prepare("delete from relay_outbox"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', 0, 0, ?, 'Asha <b>', 'asha@x.io')").bind(TEST_ORG),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values ('cus_p', 0, 0, ?, 'Phone only', '0501111111')").bind(TEST_ORG),
  ]);
});

test("one email per key, and none for a customer without an address", async () => {
  await queue("k1");
  await queue("k1");
  await queue("k2", "cus_p");
  expect((await rows()).map((r) => r.recipient_email)).toEqual(["asha@x.io"]);
});

test("a due row is sent once, with customer text escaped", async () => {
  await queue("k1");
  const mailer = createMemoryMailer();
  await forwardOutbox(db(), mailer, () => NOW);
  await forwardOutbox(db(), mailer, () => NOW);
  expect(mailer.sent).toHaveLength(1);
  const m = mailer.sent[0]!;
  expect(m).toMatchObject({ kind: "event", to: "asha@x.io", event: "wallet_credited", idempotencyKey: "k1" });
  if (m.kind !== "event") throw new Error("kind");
  expect(m.html).toContain("Asha &lt;b&gt;");
  expect(m.text).toContain("AED 50.00");
  expect((await rows())[0]!.status).toBe("sent");
});

test("a failed send waits and retries, and gives up after six tries", async () => {
  await queue("k1");
  const mailer = createMemoryMailer();
  mailer.failEvents(true);
  let at = NOW;
  await forwardOutbox(db(), mailer, () => at);
  expect((await rows())[0]).toMatchObject({ status: "pending", attempts: 1, next_attempt_at: NOW + 60_000 });
  await forwardOutbox(db(), mailer, () => at);
  expect((await rows())[0]!.attempts).toBe(1);
  at += 60_000;
  await forwardOutbox(db(), mailer, () => at);
  expect((await rows())[0]).toMatchObject({ attempts: 2, next_attempt_at: at + 4 * 60_000 });
  for (let i = 0; i < 4; i++) {
    at += 6 * 3_600_000;
    await forwardOutbox(db(), mailer, () => at);
  }
  expect((await rows())[0]).toMatchObject({ status: "failed", attempts: 6 });
});

test("it reports when the next pending row is due, and null when nothing waits", async () => {
  await queue("k1");
  const mailer = createMemoryMailer();
  mailer.failEvents(true);
  expect(await forwardOutbox(db(), mailer, () => NOW)).toBe(NOW + 60_000);
  mailer.failEvents(false);
  expect(await forwardOutbox(db(), mailer, () => NOW + 60_000)).toBeNull();
});
