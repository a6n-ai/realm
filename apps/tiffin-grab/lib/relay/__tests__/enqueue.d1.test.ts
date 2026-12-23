import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { enqueueViaRelay } from "../enqueue.d1";

let h: Awaited<ReturnType<typeof openD1>>;

beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.app).values({ trackedEmailEvents: ["order_activated"] } as never);
});

afterAll(async () => {
  await h.close();
});

describe("enqueue.d1", () => {
  it("routes tracked vs transactional vs marketing streams and deduplicates on idempotencyKey", async () => {
    const { order, user } = await seedOrder(h.db);

    const inserted = await enqueueViaRelay(h.db, [
      {
        event: "order_activated",
        channels: ["email"],
        recipientId: user.id,
        title: "Activated",
        body: "Order active",
        data: { order: { code: order.deploymentId } },
        dedupeKey: `act:${order.id}`,
      },
      {
        event: "order_receipt",
        channels: ["email"],
        recipientId: user.id,
        title: "Receipt",
        body: "Paid",
        dedupeKey: `rcp:${order.id}`,
      },
      {
        event: "order_renewal_reminder",
        channels: ["email"],
        recipientId: user.id,
        kind: "marketing",
        title: "Renew",
        body: "Renew soon",
        dedupeKey: `ren:${order.id}`,
      },
    ]);
    expect(inserted).toBe(3);

    const rows = await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientId, user.id));
    const byKey = new Map(rows.map((r) => [r.idempotencyKey, r]));
    expect(byKey.get(`act:${order.id}:email`)?.stream).toBe("tracked");
    expect(byKey.get(`rcp:${order.id}:email`)?.stream).toBe("transactional");
    expect(byKey.get(`ren:${order.id}:email`)?.stream).toBe("marketing");

    // Duplicate dedupeKey is ignored atomically by onConflictDoNothing.
    await enqueueViaRelay(h.db, [
      { event: "order_receipt", recipientId: user.id, title: "Receipt", body: "Paid", dedupeKey: `rcp:${order.id}` },
    ]);
    const rowsAfter = await h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientId, user.id));
    expect(rowsAfter.length).toBe(3);
  });
});
