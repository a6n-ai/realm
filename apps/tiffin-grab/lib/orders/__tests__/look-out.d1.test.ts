import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { clearLookOutOnEnd, clearTicketLookOut, lookOutForTicket, setOrderLookOut } from "../look-out.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

const n = async (q: string) => (await h.d1.prepare(q).first<{ n: number }>())!.n;
const notes = async (id: string) => (await h.d1.prepare(`select note from order_activities where order_id = '${id}' order by created_at, id`).all<{ note: string }>()).results.map((r: { note: string }) => r.note);

describe("look out", () => {
  it("two staff marking at once log one Marked and one changed", async () => {
    const { order } = await seedOrder(h.db, "active");
    await Promise.all([setOrderLookOut(h.db, order.id, true, "first"), setOrderLookOut(h.db, order.id, true, "second")]);
    const log = await notes(order.id);
    expect(log.filter((t: string) => t.startsWith("Marked look out for"))).toHaveLength(1);
    expect(log.filter((t: string) => t.startsWith("Look out for note changed"))).toHaveLength(1);
  });

  it("clearing an unflagged order logs nothing; clearing a flagged one logs once", async () => {
    const { order } = await seedOrder(h.db, "active");
    await setOrderLookOut(h.db, order.id, false, "nothing to clear");
    expect(await notes(order.id)).toHaveLength(0);
    await setOrderLookOut(h.db, order.id, true, "watch");
    await Promise.all([setOrderLookOut(h.db, order.id, false, "done"), setOrderLookOut(h.db, order.id, false, "done")]);
    expect((await notes(order.id)).filter((t: string) => t.startsWith("Look out for cleared"))).toHaveLength(1);
  });

  it("rejects an empty or over-long note and an unknown order", async () => {
    const { order } = await seedOrder(h.db, "active");
    await expect(setOrderLookOut(h.db, order.id, true, "  ")).rejects.toThrow("Add a note");
    await expect(setOrderLookOut(h.db, order.id, true, "x".repeat(301))).rejects.toThrow("under 300");
    await expect(setOrderLookOut(h.db, "ord_nope", true, "x")).rejects.toThrow("Order not found");
  });

  it("a ticket flags an order once, leaves a staff flag alone, and its resolve clears only its own flag", async () => {
    const { order } = await seedOrder(h.db, "active");
    await Promise.all([lookOutForTicket(h.db, order.id, "late"), lookOutForTicket(h.db, order.id, "late")]);
    expect((await notes(order.id)).filter((t: string) => t.startsWith("Marked"))).toHaveLength(1);
    await clearTicketLookOut(h.db, order.id);
    expect(await n(`select count(*) n from orders where id = '${order.id}' and look_out_at is null`)).toBe(1);
    const staff = await seedOrder(h.db, "active");
    await setOrderLookOut(h.db, staff.order.id, true, "mine");
    await lookOutForTicket(h.db, staff.order.id, "ignored");
    await clearTicketLookOut(h.db, staff.order.id);
    expect(await n(`select count(*) n from orders where id = '${staff.order.id}' and look_out_at is not null`)).toBe(1);
  });

  it("clearLookOutOnEnd clears a flag with one note and is a no-op otherwise", async () => {
    const { order } = await seedOrder(h.db, "active");
    await clearLookOutOnEnd(h.db, order.id, "completed");
    expect(await notes(order.id)).toHaveLength(0);
    await setOrderLookOut(h.db, order.id, true, "w");
    await clearLookOutOnEnd(h.db, order.id, "completed");
    await clearLookOutOnEnd(h.db, order.id, "completed");
    expect((await notes(order.id)).filter((t: string) => t.includes("cleared: completed"))).toHaveLength(1);
  });
});
