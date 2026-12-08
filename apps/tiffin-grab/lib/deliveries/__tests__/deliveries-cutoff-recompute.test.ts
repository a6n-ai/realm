import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { cutoffMsFor, nextWeekday } from "@foundry/commons";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const { db } = await import("@/db/client");
const { deleteNonSystemUsers } = await import("@/db/test-helpers");
const { auditLog, cutoffChanges, deliveries, ledgerEntries, orderActivities, orders, payments } = await import("@/db/schema");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { createOrder } = await import("../../orders/create-order");
const { getAppSettings } = await import("@/lib/settings");
const { setAppSettings } = await import("@/lib/deliveries/set-app-settings");

async function reset() {
  await db.delete(cutoffChanges);
  await db.delete(deliveries);
  await db.delete(ledgerEntries);
  await db.delete(orderActivities);
  await db.delete(payments);
  await db.delete(orders);
  await deleteNonSystemUsers();
  await db.delete(auditLog).where(eq(auditLog.entity, "app"));
}

async function makeOrder() {
  const snap = await loadCatalogSnapshot();
  const { publicId } = await createOrder({
    planKey: snap.plans[0].key,
    selections: {
      mealSizeId: snap.mealSizes[0].publicId,
      frequencyKey: "5_day",
      persons: 1,
      mealSlots: ["lunch"],
      includeSaturday: false,
      includeSunday: false,
      durationWeeks: 1,
      startDate: nextWeekday(new Date()).toISOString().slice(0, 10),
    },
    // M5V is a seeded Toronto zone -> order lands "active", giving us a real orderId to attach rows to.
    contact: { email: `u${Math.random().toString(36).slice(2)}@test.invalid`,  fullName: "A B", phone: "+16475550111", addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [o] = await db.select().from(orders).where(eq(orders.publicId, publicId));
  return o;
}

// Replaces the materialized rows with 10 deterministic scheduled rows, all well before cutoff.
async function activatedOrder() {
  const o = await makeOrder();
  await db.delete(deliveries).where(eq(deliveries.orderId, o.id));
  const dates = [
    "2030-01-07", "2030-01-08", "2030-01-09", "2030-01-10", "2030-01-11",
    "2030-01-14", "2030-01-15", "2030-01-16", "2030-01-17", "2030-01-18",
  ];
  await db.insert(deliveries).values(dates.map((deliveryDate) => ({
    orderId: o.id,
    deliveryDate,
    status: "scheduled" as const,
    cutoffAt: Date.now() + 1e9,
  })));
  return o;
}

describe("setAppSettings recomputes cutoff_at (integration)", () => {
  beforeEach(reset);
  afterAll(reset);

  it("recomputes cutoff_at for not-yet-missed rows and freezes missed ones", async () => {
    const original = await getAppSettings();
    try {
      const o = await activatedOrder();
      const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id));
      const missed = rows[0];
      const frozen = Date.now() - 1000;
      await db.update(deliveries).set({ cutoffAt: frozen }).where(eq(deliveries.id, missed.id));

      await setAppSettings({ timezone: "America/Toronto", cutoffHour: 10 });

      const [after] = await db.select().from(deliveries).where(eq(deliveries.id, missed.id));
      expect(after.cutoffAt).toBe(frozen);
      const [future] = await db.select().from(deliveries).where(eq(deliveries.id, rows[1].id));
      expect(future.cutoffAt).toBe(cutoffMsFor(rows[1].deliveryDate, 10, "America/Toronto"));
    } finally {
      await setAppSettings(original);
    }
  });

  it("recomputes cutoff_at using the new timezone, not the old one", async () => {
    const original = await getAppSettings();
    try {
      const o = await activatedOrder();
      const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id));

      // America/Vancouver has a different UTC offset than the America/Toronto default/schema
      // default, so this fails if patch.timezone is ever swapped for a hardcoded "America/Toronto".
      await setAppSettings({ timezone: "America/Vancouver", cutoffHour: 9 });

      for (const row of rows) {
        const [after] = await db.select().from(deliveries).where(eq(deliveries.id, row.id));
        expect(after.cutoffAt).toBe(cutoffMsFor(row.deliveryDate, 9, "America/Vancouver"));
      }
    } finally {
      await setAppSettings(original);
    }
  });

  it("does not resurrect a row whose cutoff lapsed mid-loop (simulated race)", async () => {
    const original = await getAppSettings();
    try {
      const o = await activatedOrder();
      const rows = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id));
      const target = rows[0];

      // Selected as future by setAppSettings's SELECT; lapse it here to simulate a concurrent change
      // between that SELECT and the per-row UPDATE.
      const lapsed = Date.now() - 1000;
      await db.update(deliveries).set({ cutoffAt: lapsed }).where(eq(deliveries.id, target.id));

      await setAppSettings({ timezone: "America/Toronto", cutoffHour: 11 });

      const [after] = await db.select().from(deliveries).where(eq(deliveries.id, target.id));
      expect(after.cutoffAt).toBe(lapsed); // guarded UPDATE must skip the now-lapsed row
    } finally {
      await setAppSettings(original);
    }
  });

  it("keeps a dated change's hour on its dates when the general hour changes", async () => {
    const original = await getAppSettings();
    try {
      const o = await activatedOrder();
      await db.insert(cutoffChanges).values({ fromDate: "2030-01-09", untilDate: "2030-01-10", hour: 8 });
      await setAppSettings({ timezone: "America/Toronto", cutoffHour: 10 });
      for (const row of await db.select().from(deliveries).where(eq(deliveries.orderId, o.id))) {
        const hour = row.deliveryDate === "2030-01-09" || row.deliveryDate === "2030-01-10" ? 8 : 10;
        expect(row.cutoffAt).toBe(cutoffMsFor(row.deliveryDate, hour, "America/Toronto"));
      }
    } finally {
      await setAppSettings({ ...original, cutoffHour: original.baseCutoffHour });
    }
  });

  it("recomputes a Sunday drop's cutoff like any other day", async () => {
    const original = await getAppSettings();
    try {
      const o = await activatedOrder();
      await db.delete(deliveries).where(eq(deliveries.orderId, o.id));
      await db.insert(deliveries).values(["2030-01-06", "2030-01-13"].map((deliveryDate) => ({ orderId: o.id, deliveryDate, status: "scheduled" as const, cutoffAt: Date.now() + 1e9 })));
      await setAppSettings({ timezone: "America/Toronto", cutoffHour: 10 });
      const after = await db.select().from(deliveries).where(eq(deliveries.orderId, o.id));
      for (const row of after) expect(row.cutoffAt).toBe(cutoffMsFor(row.deliveryDate, 10, "America/Toronto"));
    } finally {
      await setAppSettings(original);
    }
  });
});
