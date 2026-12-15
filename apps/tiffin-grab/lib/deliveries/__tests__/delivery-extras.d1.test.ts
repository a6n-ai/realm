import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { extraTiffinLabel, extraTiffinLabelAt, loadExtraDates, loadMovesIn } from "../delivery-extras.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("delivery-extras.d1", () => {
  it("loads extra dates and moves in oldest-first order, including across >100 delivery ids", async () => {
    expect(await loadExtraDates(h.db, [])).toEqual(new Map());
    expect(await loadMovesIn(h.db, [])).toEqual(new Map());

    const { order } = await seedOrder(h.db, "active");
    const rows = Array.from({ length: 110 }, (_, i) => {
      const d = new Date(Date.UTC(2030, 3, 1) + i * 86_400_000).toISOString().slice(0, 10);
      return { orderId: order.id, organizationId: order.organizationId, deliveryDate: d, cutoffAt: 1 };
    });
    const deliveries: (typeof s.deliveries.$inferSelect)[] = [];
    for (let i = 0; i < rows.length; i += 3) deliveries.push(...(await h.db.insert(s.deliveries).values(rows.slice(i, i + 3) as never).returning()));

    const first = deliveries[0]!;
    const last = deliveries.at(-1)!;
    await h.db.insert(s.deliveryExtraTiffins).values([
      { deliveryId: first.id, eatDate: "2030-04-01" },
      { deliveryId: first.id, eatDate: "2030-04-01" },
      { deliveryId: last.id, eatDate: "2030-07-19" },
    ] as never);

    // Same createdAt timestamp: rowid breaks ties in insertion order.
    await h.db.insert(s.deliveryMoves).values([
      { orderId: order.id, fromDeliveryId: deliveries[1]!.id, toDeliveryId: first.id, fromEatDate: "2030-04-02", toEatDate: "2030-04-01", createdAt: 100 },
      { orderId: order.id, fromDeliveryId: null, toDeliveryId: first.id, fromEatDate: null, toEatDate: "2030-04-01", createdAt: 100 },
      { orderId: order.id, fromDeliveryId: deliveries[2]!.id, toDeliveryId: last.id, fromEatDate: "2030-04-03", toEatDate: "2030-07-19", createdAt: 100 },
    ] as never);

    const ids = deliveries.map((d) => d.id);
    const extras = await loadExtraDates(h.db, ids);
    expect(extras.get(first.id)).toEqual(["2030-04-01", "2030-04-01"]);
    expect(extras.get(last.id)).toEqual(["2030-07-19"]);

    const moves = await loadMovesIn(h.db, ids);
    expect(moves.get(first.id)).toEqual([
      { toEatDate: "2030-04-01", fromEatDate: "2030-04-02" },
      { toEatDate: "2030-04-01", fromEatDate: null },
    ]);
    expect(moves.get(last.id)).toEqual([{ toEatDate: "2030-07-19", fromEatDate: "2030-04-03" }]);

    expect(extraTiffinLabel(undefined)).toBe("Extra");
    expect(extraTiffinLabel(null)).toBe("Extra · pool");
    expect(extraTiffinLabel("2030-04-02")).toBe("Extra · Apr 2");
    expect(extraTiffinLabelAt(moves.get(first.id), "2030-04-01", 0)).toBeNull();
    expect(extraTiffinLabelAt(moves.get(first.id), "2030-04-01", 1)).toBe("Extra · Apr 2");
    expect(extraTiffinLabelAt(moves.get(first.id), "2030-04-01", 2)).toBe("Extra · pool");
    expect(extraTiffinLabelAt(moves.get(first.id), "2030-04-01", 3)).toBe("Extra");
  });
});
