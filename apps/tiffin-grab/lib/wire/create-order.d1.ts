// createOrder as the app calls it: (input, opts). The global db and the seams createOrderDepsD1 leaves outside the database are bound here.
import { createLogger } from "@foundry/commons/logger";
import type { SendMetaEventArgs } from "@foundry/meta-pixel";
import { runInBackground } from "@foundry/cloud/background";
import { db } from "@/db/d1/client";
import { geocodeAddress } from "@/lib/catalog/serviceable.d1";
import { sendMetaEventAwaitD1 } from "@/lib/meta/capi.d1";
import { sendMetaPurchaseOnce } from "@/lib/meta/purchase.d1";
import { createOrderD1 } from "@/lib/orders/create-order.d1";
import { createOrderDepsD1, type CreateOrderOutside } from "@/lib/orders/create-order.wiring.d1";
import { unpaidDepsD1 } from "@/lib/orders/cancel-order.d1";
import { cancelOpenIntent } from "@/lib/payments/stripe-expiry.d1";
import { stripeRuntime } from "@/lib/payments/stripe.d1";
import { removeStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { defaultOrgIdD1 } from "@/lib/staff/default-owner.d1";
import { isProduction } from "@/lib/runtime/env";

const log = createLogger("create-order");

export function createOrderOutside(): CreateOrderOutside {
  return {
    production: isProduction(),
    organizationId: () => defaultOrgIdD1(db),
    metaPurchase: (paymentId) => runInBackground(() => sendMetaPurchaseOnce(db, paymentId, {
      send: (args, site) => sendMetaEventAwaitD1(args as SendMetaEventArgs, site),
      currency: async () => (await getAppSettingsD1(db)).currency,
    }), "meta purchase"),
    log,
    stripeRuntime: stripeRuntime,
    unpaid: unpaidDepsD1({
      cancelOpenIntent: async (ref) => {
        const stripe = (await stripeRuntime())?.stripe;
        return cancelOpenIntent(stripe ? { retrieve: (id) => stripe.paymentIntents.retrieve(id), cancel: (id) => stripe.paymentIntents.cancel(id) } : null, ref);
      },
      removeStops: async (stops) => void (await removeStopsBestEffort(db, stops)),
    }),
    geocode: geocodeAddress,
  };
}

export const createOrder = (input: Parameters<typeof createOrderD1>[2], opts: Parameters<typeof createOrderD1>[3] = {}) =>
  createOrderD1(db, createOrderDepsD1(db, createOrderOutside()), input, opts);
