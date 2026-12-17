// The orders service as the app calls it: same method names as the PG `ordersService`, so an entry point only changes its import path.
// Everything the D1 twin takes as an argument is bound here once: the global db, the signed-in staff member and their visible clients,
// the calendar, start and award seams.
import { AuthError, NotFoundError } from "@foundry/commons";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { getSession } from "@/lib/auth/session.d1";
import { can } from "@/lib/auth/guards.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { removeStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import * as orders from "@/lib/orders/orders.service.d1";
import { startDepsD1 } from "@/lib/orders/start-deps.d1";
import { awardOrderCoins } from "@/lib/wallet/wallet.d1";
import { awardReferral } from "@/lib/referrals/referrals.d1";
import { getAppSettingsD1, loadAwardConfigsD1 } from "@/lib/settings/settings.d1";
import { assertReassignAllowed, resolveAssignableOwner } from "@/lib/staff/reassign.d1";

/** The signed-in staff member and the clients they may see: an order outside them reads as missing. */
async function actor(): Promise<orders.StaffActor> {
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  return { userId: session.user.id, visible: await resolveSessionVisibleOrgIds(session) };
}

export function outside(): orders.OrdersOutside {
  const deps = d1CalendarDeps(db);
  return {
    deps,
    app: async () => {
      const a = await getAppSettingsD1(db);
      return { timezone: a.timezone, cutoffHour: a.cutoffHour, weeklyCutoffs: a.weeklyCutoffs, minTiffinsPerWeek: a.minTiffinsPerWeek, maxTiffinsPerWeek: a.maxTiffinsPerWeek };
    },
    start: startDepsD1(deps),
    award: async (conn, order, paid) => {
      const cfg = await loadAwardConfigsD1(conn);
      const o = { ...order, pricingSnapshot: order.pricingSnapshot as { taxTotal?: number } | null };
      await awardReferral(conn, o, paid, cfg.referral);
      await awardOrderCoins(conn, o, paid, cfg.coins);
    },
  };
}

export const ordersService = {
  activate: async (orderId: string) => orders.activateOrder(db, outside(), await actor(), orderId),
  startMigrated: async (orderId: string, startDate: string) => orders.startMigrated(db, outside(), await actor(), orderId, startDate),
  startAllMigrated: async (fromDate: string) => orders.startAllMigrated(db, outside(), await actor(), fromDate),
  changeStartDate: async (orderId: string, startDate: string, opts: { force?: boolean; reset?: boolean } = {}) => orders.changeStartDate(db, outside(), await actor(), orderId, startDate, opts),
  changeEatingDays: async (orderId: string, days: Parameters<typeof orders.changeEatingDays>[4]) => orders.changeEatingDays(db, outside(), await actor(), orderId, days),
  startChangeBlocker: (orderId: string, status: string, reset = false) => orders.startChangeBlocker(db, orderId, status, reset),

  /** The signed-in customer's own order; anything else reads as missing. */
  customerStartChange: async (orderId: string) => {
    const session = await getSession();
    return session?.user ? orders.customerStartChange(db, outside(), session.user.id, orderId) : null;
  },

  async cancel(orderId: string): Promise<void> {
    // External call, after the batch committed: a synced stop must not survive a cancelled order.
    await removeStopsBestEffort(db, await orders.cancelOrder(db, await actor(), orderId));
  },

  /** A staff note on the order's activity log. The author is the session; the caller has already checked the order is visible. */
  async addNote(orderId: string, note: string): Promise<void> {
    const who = await actor();
    const [order] = await db.select({ organizationId: s.orders.organizationId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
    if (!order) throw new NotFoundError("Order not found");
    await orders.assertOrderVisible(db, orderId, who.visible);
    await db.insert(s.orderActivities).values({ orderId, type: "note", note, createdBy: who.userId, organizationId: order.organizationId } as never);
  },

  async reassign(orderId: string, ownerId: string): Promise<void> {
    assertReassignAllowed(await can({ member: ["update"] }));
    const who = await actor();
    await orders.assertOrderVisible(db, orderId, who.visible);
    const [order] = await db.select({ organizationId: s.orders.organizationId }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
    const owner = await resolveAssignableOwner(db, ownerId, who.visible, order?.organizationId ?? null);
    await db.update(s.orders).set({ currentOwner: owner.id, updatedBy: who.userId, updatedAt: Date.now() }).where(eq(s.orders.id, orderId));
  },
};
