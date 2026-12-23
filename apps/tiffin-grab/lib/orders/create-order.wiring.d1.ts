import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { findZoneWith, storeOriginD1, type ZoneEnv } from "@/lib/catalog/zone-match.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { cleanDraftPicksWith } from "@/lib/menu/draft-picks-core";
import { getAppSettingsD1, loadAwardConfigsD1, getDiscountPolicyD1, getPaymentConfigD1, loadCoinConfigD1 } from "@/lib/settings/settings.d1";
import type { AddressDeps } from "@/lib/services/addresses.d1";
import { quoteTrialWith } from "@/lib/trial/quote-core";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import { noticeStatementsD1, type StreamFor } from "@/lib/notifications/enqueue.d1";
import { replaceOlderUnpaidCheckouts, type UnpaidDeps } from "./unpaid-checkouts.d1";
import { awardReferral } from "@/lib/referrals/referrals.d1";
import { awardOrderCoins } from "@/lib/wallet/wallet.d1";
import { defaultOwnerD1 } from "@/lib/staff/default-owner.d1";
import { recordPurchaseD1 } from "@/lib/inquiries/inquiry-links.d1";
import { taxDepsD1 } from "@/lib/tax/tax-deps.d1";
import type { CreateOrderDeps } from "./create-order.d1";

/** What stays outside the database: the things that call another service, send mail, or read the request. */
export type CreateOrderOutside = Pick<CreateOrderDeps, "production" | "organizationId" | "metaPurchase" | "log" | "now"> & {
  /** Address to point; used for a circle zone and for saved-address coordinates. Null when it cannot. */
  /** The Stripe client and config for Stripe Tax; null when Stripe is not usable. */
  stripeRuntime: Parameters<typeof taxDepsD1>[1]["runtime"];
  taxCache?: Parameters<typeof taxDepsD1>[1]["cache"];
  /** The mail stream for an event: tracked events are the admin's setting. Default transactional. */
  streamFor?: StreamFor;
  /** Cancels a stale unpaid card order and its open Stripe intent: both reach outside the database. */
  unpaid: UnpaidDeps;
  geocode(address: string): Promise<{ lat: number; lng: number } | null>;
  audit?: AddressDeps["audit"];
  actor?: AddressDeps["actor"];
};

/** The zone check and the address service share one reading of the catalog, so a saved address and an order land in the same zone. */
export function zoneEnvD1(db: Db, geocode: ZoneEnv["geocode"]): ZoneEnv {
  return { storeOrigin: (orgId) => storeOriginD1(db, orgId), geocode };
}

/**
 * Every createOrder seam that reads the database, wired to D1. Each call reads fresh; a cache goes in front of the catalog and settings
 * reads once the request path is known.
 */
export function createOrderDepsD1(db: Db, out: CreateOrderOutside): CreateOrderDeps {
  const env = zoneEnvD1(db, out.geocode);
  const { geocode, audit, actor, stripeRuntime, taxCache, streamFor, unpaid, ...rest } = out;
  const calendar = d1CalendarDeps(db);
  return {
    ...rest,
    loadSnapshot: async (orgId) => loadCatalogSnapshotD1(db, await getAppSettingsD1(db, out.now?.()), orgId, out.now?.()),
    findZone: (zones, at, orgId) => findZoneWith(env, zones as never, at, orgId) as never,
    settings: async () => {
      const { defaultCountry, currency } = await getAppSettingsD1(db, out.now?.());
      return { defaultCountry, currency };
    },
    paymentConfig: () => getPaymentConfigD1(db),
    coinConfig: (currency) => loadCoinConfigD1(db, currency),
    discountPolicy: () => getDiscountPolicyD1(db),
    cleanDraftPicks: (raw, ctx, planned) => cleanDraftPicksWith(raw, planned, async (date) => (await calendar.moveEnv({ planId: ctx.planId, mealSizeId: ctx.mealSizeId } as never)).listedDishes(date)),
    quoteTrial: async (snapshot, selections, startBase) => {
      const orgId = await out.organizationId();
      return quoteTrialWith((foodCategory) => getTrialSettingsD1(db, orgId, foodCategory), snapshot, selections, startBase);
    },
    // A no-rail order is paid on creation, so it earns now; a real method earns in verifyPayment.
    awards: async (conn, order) => {
      const cfg = await loadAwardConfigsD1(conn);
      const o = { ...order, pricingSnapshot: order.pricingSnapshot as { taxTotal?: number } | null };
      await awardReferral(conn, o, "simulated_paid", cfg.referral);
      await awardOrderCoins(conn, o, "simulated_paid", cfg.coins);
    },
    replaceOlderUnpaid: async (userId, orderId) => void (await replaceOlderUnpaidCheckouts(db, unpaid, userId, orderId)),
    defaultOwner: (actorId) => defaultOwnerD1(db, actorId, "order"),
    recordPurchase: async (a) => {
      await recordPurchaseD1(db, a, {
        now: out.now?.() ?? Date.now(),
        systemUserId: async () => (await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.isSystem, true)).limit(1))[0]?.id ?? null,
      });
    },
    notices: (n) => noticeStatementsD1(db, n, { now: out.now?.(), streamFor }),
    tax: taxDepsD1(db, { runtime: stripeRuntime, cache: taxCache, now: out.now }),
    calendar,
    addresses: {
      geocode,
      audit,
      actor,
      now: out.now,
      zoneFor: async (snapshot, orgId) => {
        const { zones } = await loadCatalogSnapshotD1(db, await getAppSettingsD1(db, out.now?.()), orgId, out.now?.());
        const address = [snapshot.addressLine, snapshot.city, snapshot.postalCode].join(", ");
        return (await findZoneWith(env, zones, { postalCode: snapshot.postalCode, address }, orgId))?.publicId ?? null;
      },
    },
  };
}
