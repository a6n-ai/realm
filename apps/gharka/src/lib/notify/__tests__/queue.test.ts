import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import type { Env } from "../../../env";
import { createMemoryMailer } from "../../mail/memory-mailer";
import { consumeOutbox, flushOutbox, MAX_RETRY_S, MIN_RETRY_S, retryDelaySeconds } from "../flush";
import { emailStmt } from "../outbox";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const queued = () => getDb(env).run(emailStmt({ org: TEST_ORG, event: "wallet_credited", key: "k1", customerId: "cus_a", vars: { amount: 5000 }, at: NOW }));
const fakeQueue = () => ({ send: vi.fn(async () => {}) });
const withQueue = (q: ReturnType<typeof fakeQueue>) => ({ ...env, OUTBOX: q }) as unknown as Env;

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    orgStmt(),
    env.DB.prepare("delete from relay_outbox"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', 0, 0, ?, 'Asha', 'asha@x.io')").bind(TEST_ORG),
  ]);
});

test("the retry delay stays inside what a queue allows", () => {
  expect(retryDelaySeconds(NOW - 5000, NOW)).toBe(MIN_RETRY_S);
  expect(retryDelaySeconds(NOW + 240_000, NOW)).toBe(240);
  expect(retryDelaySeconds(NOW + 10 * 86_400_000, NOW)).toBe(MAX_RETRY_S);
});

test("a send that fails leaves one delayed wake-up on the queue", async () => {
  await queued();
  const q = fakeQueue();
  const mailer = createMemoryMailer();
  mailer.failEvents(true);
  expect(await flushOutbox(withQueue(q), { mailer, now: () => NOW })).toBe(true);
  expect(q.send).toHaveBeenCalledTimes(1);
  expect(q.send).toHaveBeenCalledWith({ at: NOW }, { delaySeconds: 60 });
});

test("a clean send queues no wake-up, and a missing queue is fine", async () => {
  await queued();
  const q = fakeQueue();
  expect(await flushOutbox(withQueue(q), { mailer: createMemoryMailer(), now: () => NOW })).toBe(true);
  expect(q.send).not.toHaveBeenCalled();
  await queued();
  expect(await flushOutbox(env, { mailer: createMemoryMailer(), now: () => NOW })).toBe(true);
});

test("the consumer acks a batch after one tick, and retries it when the tick breaks", async () => {
  await queued();
  const msg = () => ({ ack: vi.fn(), retry: vi.fn() });
  const [a, b] = [msg(), msg()];
  await consumeOutbox({ messages: [a, b] } as never, env);
  expect(a.ack).toHaveBeenCalled();
  expect(b.ack).toHaveBeenCalled();
  expect((await getDb(env).all<{ status: string }>(sql`SELECT status FROM relay_outbox`))[0]!.status).toBe("sent");

  const broken = msg();
  await consumeOutbox({ messages: [broken] } as never, { ...env, DB: undefined } as unknown as Env);
  expect(broken.retry).toHaveBeenCalledWith({ delaySeconds: MIN_RETRY_S });
  expect(broken.ack).not.toHaveBeenCalled();
});
