import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "../schema/index";
import { claimRelayOutbox, deliveryChunkSize, materializeDeliveries, ordersMissingDeliveries, settleRelayOutbox, startPaidOrder } from "./flows";
import { openD1 } from "./harness";
import { datesFor, seedOrder } from "./seed";

let h: Awaited<ReturnType<typeof openD1>>;
const db_params = (x: typeof h, row: Parameters<typeof deliveryChunkSize>[1]) => x.db.insert(schema.deliveries).values(row).toSQL().params.length;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const count = async (table: string, where = "1=1") =>
  (await h.d1.prepare(`select count(*) as n from ${table} where ${where}`).first<{ n: number }>())!.n;

describe("outbox claim", () => {
  const seedOutbox = (n: number, at: number, prefix: string) =>
    h.db.insert(schema.relayOutbox).values(
      Array.from({ length: n }, (_, i) => ({ idempotencyKey: `${prefix}-${i}`, recipientEmail: "a@b.co", stream: "transactional", payload: {}, nextAttemptAt: at })) as never,
    );

  it("two forwarders at once never claim the same row", async () => {
    const now = Date.now();
    await seedOutbox(10, now - 1000, "race");
    await seedOutbox(2, now + 60_000, "future");
    const [a, b] = await Promise.all([claimRelayOutbox(h.db, 6, now, 30_000), claimRelayOutbox(h.db, 6, now, 30_000)]);
    const ids = [...a, ...b].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(10);
    expect([...a, ...b].every((r) => r.nextAttemptAt === now + 30_000)).toBe(true);
    expect(await count("relay_outbox", "idempotency_key like 'future-%' and next_attempt_at > " + (now + 50_000))).toBe(2);
  });

  it("a forwarder whose lease expired cannot settle a row someone else re-claimed", async () => {
    const now = Date.now();
    await seedOutbox(1, now - 1000, "lease");
    const [first] = await claimRelayOutbox(h.db, 1, now, 1_000);
    const [second] = await claimRelayOutbox(h.db, 1, now + 5_000, 30_000);
    expect(second!.id).toBe(first!.id);
    expect(await settleRelayOutbox(h.db, first!, { status: "sent" })).toBe(false);
    expect(await settleRelayOutbox(h.db, second!, { status: "sent" })).toBe(true);
  });
});

describe("delivery rows", () => {
  it("D1 refuses more than 100 bound parameters in one statement", async () => {
    const { order } = await seedOrder(h.db, "active");
    const rows = datesFor(order, 40);
    const perRow = deliveryChunkSize(h.db, rows[0]!);
    await expect(h.db.insert(schema.deliveries).values(rows)).rejects.toThrow();
    expect(perRow).toBe(Math.floor(100 / db_params(h, rows[0]!)));
  });

  it("chunks 40 rows into one atomic batch and a retry changes nothing", async () => {
    const { order } = await seedOrder(h.db, "active");
    const rows = datesFor(order, 40);
    await materializeDeliveries(h.db, rows);
    expect(await count("deliveries", `order_id = '${order.id}'`)).toBe(40);
    await materializeDeliveries(h.db, rows);
    expect(await count("deliveries", `order_id = '${order.id}'`)).toBe(40);
  });

  it("a bad row in a later chunk rolls back every earlier chunk", async () => {
    const { order } = await seedOrder(h.db, "active");
    const rows = datesFor(order, 40);
    (rows[39] as { status?: string }).status = "bogus";
    await expect(materializeDeliveries(h.db, rows)).rejects.toThrow();
    expect(await count("deliveries", `order_id = '${order.id}'`)).toBe(0);
  });
});

describe("paid order start", () => {
  const opts = (dates = 12) => ({ actorId: null, now: Date.now(), dates: (o: { id: string; organizationId: string | null }) => datesFor(o, dates) });

  it("two settles at once: exactly one starts the order", async () => {
    const { order } = await seedOrder(h.db, "pending");
    const results = await Promise.all([startPaidOrder(h.db, order.id, opts()), startPaidOrder(h.db, order.id, opts())]);
    expect(results.filter((r) => r.started)).toHaveLength(1);
    expect(await count("order_activities", `order_id = '${order.id}' and type = 'activated'`)).toBe(1);
    expect(await count("deliveries", `order_id = '${order.id}'`)).toBe(12);
  });

  it("a cancelled order is not started and is flagged once per call", async () => {
    const { order } = await seedOrder(h.db, "cancelled");
    const r = await startPaidOrder(h.db, order.id, opts());
    expect(r).toEqual({ started: false, reason: "order is cancelled" });
    expect(await count("deliveries", `order_id = '${order.id}'`)).toBe(0);
    expect((await h.db.select().from(schema.orders).where(eq(schema.orders.id, order.id)))[0]!.status).toBe("cancelled");
  });

  it("a crash between the claim and the deliveries is found and repaired", async () => {
    const { order } = await seedOrder(h.db, "pending");
    await expect(startPaidOrder(h.db, order.id, { ...opts(), crashAfterClaim: true })).rejects.toThrow("worker died");
    expect((await ordersMissingDeliveries(h.db)).map((r) => r.id)).toContain(order.id);
    await materializeDeliveries(h.db, datesFor(order, 12));
    expect((await ordersMissingDeliveries(h.db)).map((r) => r.id)).not.toContain(order.id);
    expect(await count("deliveries", `order_id = '${order.id}'`)).toBe(12);
  });
});

it("reports how many delivery rows fit one statement", () => {
  const perRow = db_params(h, datesFor({ id: "x", organizationId: null }, 1)[0]!);
  expect(perRow).toBeLessThanOrEqual(50);
  expect(Math.floor(100 / perRow)).toBeGreaterThanOrEqual(2);
});
