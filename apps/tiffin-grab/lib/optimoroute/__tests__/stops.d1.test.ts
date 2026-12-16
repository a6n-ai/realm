import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { removeStopsBestEffort } from "../stops.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

async function setup(installed: boolean) {
  const m = await seedOrder(h.db, "active");
  const [app] = await h.db.select({ id: s.app.id }).from(s.app).limit(1);
  const cfg = { optimoroute: { installed } } as never;
  if (app) await h.db.update(s.app).set({ integrationsConfig: cfg }).where(eq(s.app.id, app.id));
  else await h.db.insert(s.app).values({ integrationsConfig: cfg } as never);
  const rows = await h.db.insert(s.deliveries).values([
    { orderId: m.order.id, organizationId: m.org.id, deliveryDate: "2030-01-07", cutoffAt: 1000, status: "scheduled", routeSyncedAt: 5, routeDriverName: "Sam", routeStopNumber: 2 },
    { orderId: m.order.id, organizationId: m.org.id, deliveryDate: "2030-01-08", cutoffAt: 1000, status: "scheduled" },
  ] as never).returning();
  return rows.map((r) => ({ publicId: r.id, routeSyncedAt: r.routeSyncedAt }));
}
const ok = () => vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));

describe("removeStopsBestEffort on D1", () => {
  it("deletes only stops that were synced and clears their route stamp", async () => {
    const [synced, unsynced] = await setup(true);
    const fetch = ok();
    const out = await removeStopsBestEffort(h.db, [synced!, unsynced!], { apiKey: "k", fetch: fetch as never });
    expect(out).toEqual({ removed: [synced!.publicId], failed: [] });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toContain("/delete_order?key=k");
    const [row] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, synced!.publicId));
    expect(row!.routeSyncedAt).toBeNull();
    expect(row!.routeDriverName).toBeNull();
  });

  it("leaves the stamp when the call fails, and makes no call when the integration is off", async () => {
    const [synced] = await setup(true);
    const bad = vi.fn(async () => new Response("no", { status: 400 }));
    const out = await removeStopsBestEffort(h.db, [synced!], { apiKey: "k", fetch: bad as never });
    expect(out.failed).toEqual([synced!.publicId]);
    const [row] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.id, synced!.publicId));
    expect(row!.routeSyncedAt).not.toBeNull();

    const [off] = await setup(false);
    const never = ok();
    expect(await removeStopsBestEffort(h.db, [off!], { apiKey: "k", fetch: never as never })).toEqual({ removed: [], failed: [] });
    expect(never).not.toHaveBeenCalled();
  });
});
