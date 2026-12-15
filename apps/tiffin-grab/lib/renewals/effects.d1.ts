import { createLogger } from "@foundry/commons/logger";
import type { Db } from "@/db/d1/client";
import { logReminderSent, openRenewal, reconcileOrders } from "@/lib/inquiries/inquiry-links.d1";
import type { RenewalEffects } from "@/lib/notifications/renewal-reminder.d1";
import { stripeMethodAvailable } from "@/lib/payments/stripe.d1";
import { deliveryState } from "@/lib/relay/delivery-state.d1";
import { loadBuilderInputsD1 } from "@/lib/wizard/builder-inputs.d1";
import type { CustomerRenewalEffects } from "./renewals.service.d1";

const log = createLogger("renewals.effects");

/** The inquiry bookkeeping around the renewal reminder run. It reports its own failures and never stops the customer emails. */
export const reminderBookkeepingD1 = (db: Db): NonNullable<RenewalEffects["bookkeeping"]> => ({
  openRenewal: (orderId) => openRenewal(db, orderId),
  logReminderSent: (orderId, key) => logReminderSent(db, orderId, key),
  reconcile: (sinceMs) => reconcileOrders(db, sinceMs),
  onError: (err, what) => log.warn({ err }, what),
});

/** The reminder rows' delivery state, from relay_outbox. D1 has no suppression table, so no suppression lookup is given. */
export const customerRenewalEffectsD1 = (db: Db): CustomerRenewalEffects => ({
  deliveryState: (keys) => deliveryState(db, keys),
});

/** What quick renew needs from outside the renewals service: the plan builder inputs and whether the card option is live. */
export const quickRenewDepsD1 = (db: Db) => ({
  loadBuilderInputs: (orgId: string | null) => loadBuilderInputsD1(db, orgId),
  stripeMethodAvailable,
});
