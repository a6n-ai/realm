import { db } from "@/db/d1/client";
import { requireStaffOrg } from "@/lib/auth/org-access.d1";
import { loadOwnerOptions as loadOwnerOptionsD1 } from "@/lib/list/facet-options.d1";
import * as list from "@/lib/payments/payments-list.service.d1";
import { deliveryState } from "@/lib/relay/delivery-state.d1";
import { settleStaleOnView as settleStaleD1 } from "@/lib/payments/payment-stripe.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { proofView } from "@/lib/wire/attachments.d1";
import { visible } from "@/lib/wire/viewer.d1";
/** Payments page-data with the same names and arguments as the Postgres services, bound to the signed-in staff member and the Worker's D1 database. */
export { OVERDUE_DAYS, type PaymentKpis } from "@/lib/payments/payments-list.service.d1";
export { stripeRuntime } from "@/lib/payments/stripe.d1";
type Dated = { from?: string; to?: string };
const timezone = async () => (await getAppSettingsD1(db)).timezone;
export const loadOwnerOptions = async () => loadOwnerOptionsD1(db, await visible(), await requireStaffOrg().catch(() => null));
export const getPaymentKpis = async (sp: Dated, now = Date.now(), method?: "etransfer" | "stripe") => list.getPaymentKpis(db, await visible(), sp, { timezone: await timezone(), now, method });
export const countStripeAttention = async (sp: Dated) => list.countStripeAttention(db, await visible(), sp, { timezone: await timezone() });
export const getLedgerKpis = async (sp: Dated) => list.getLedgerKpis(db, await visible(), sp, { timezone: await timezone() });
export const getLogKpis = async (sp: Dated) => list.getLogKpis(db, await visible(), sp, { timezone: await timezone() });
export const listPayments = async (sp: Parameters<typeof list.listPayments>[2], opts: Parameters<typeof list.listPayments>[3] = {}) =>
  list.listPayments(db, await visible(), sp, { timezone: await timezone(), ...opts }, {
    deliveryState: (keys) => deliveryState(db, keys),
    proofView: (proof, folders) => proofView(proof as Parameters<typeof proofView>[0], folders),
  });
type StaleRow = Omit<Parameters<typeof settleStaleD1>[0][number], "id"> & { publicId: string };
/** A D1 payment's public id is its id, so the lazy settle reads it from there. */
export const settleStaleOnView = (rows: readonly StaleRow[]) => settleStaleD1(rows.map((r) => ({ ...r, id: r.publicId })));
