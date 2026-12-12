import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { emailAnalytics } from "../analytics";

// Tue 8 Dec 2026, 10:00 in Dubai.
const NOW = Date.parse("2026-12-08T06:00:00Z");
const DAY = 86_400_000;
const db = () => getDb(env);

const row = (n: number, event: string, status: string, ageDays: number, org = TEST_ORG) =>
  env.DB.prepare(
    `insert into relay_outbox (id, created_at, organization_id, event, idempotency_key, recipient_id, recipient_email, status, attempts, next_attempt_at)
     values (?, ?, ?, ?, ?, 'cus_a', 'a@x.io', ?, 0, 0)`,
  ).bind(`rob_${n}`, NOW - ageDays * DAY, org, event, `k${n}`, status);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values (?, 'Test org', 'test-org', 0)").bind(TEST_ORG).run();
  await db().run(sql`DELETE FROM relay_outbox`);
});

test("an empty kitchen reports zeros and a flat 30-day series", async () => {
  const a = await emailAnalytics(db(), TEST_ORG, NOW);
  expect(a.totals).toEqual({ sent: 0, suppressed: 0, failed: 0, pending: 0 });
  expect(a.byEvent).toEqual([]);
  expect(a.days).toHaveLength(30);
  expect(a.days.at(-1)!.date).toBe("2026-12-08");
  expect(a.days.every((d) => d.sent === 0)).toBe(true);
});

test("counts by status and event over the last 30 days only, for this kitchen only", async () => {
  await env.DB.batch([
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_other', 'Other', 'other', 0)"),
    row(1, "order_created", "sent", 0),
    row(2, "order_created", "sent", 1),
    row(3, "payment_received", "sent", 1),
    row(4, "order_created", "suppressed", 2),
    row(5, "ticket_reply", "failed", 3),
    row(6, "ticket_reply", "pending", 0),
    row(7, "order_created", "sent", 45),
    row(8, "order_created", "sent", 0, "org_other"),
  ]);
  const a = await emailAnalytics(db(), TEST_ORG, NOW);
  expect(a.totals).toEqual({ sent: 3, suppressed: 1, failed: 1, pending: 1 });
  expect(a.byEvent).toEqual([
    { event: "order_created", sent: 2, suppressed: 1, failed: 0, pending: 0 },
    { event: "ticket_reply", sent: 0, suppressed: 0, failed: 1, pending: 1 },
    { event: "payment_received", sent: 1, suppressed: 0, failed: 0, pending: 0 },
  ]);
  expect(a.days.at(-1)).toEqual({ date: "2026-12-08", sent: 1, other: 1 });
  expect(a.days.at(-2)).toEqual({ date: "2026-12-07", sent: 2, other: 0 });
});
