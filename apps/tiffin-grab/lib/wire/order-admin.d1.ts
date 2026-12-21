// Staff order admin as the actions call it: the PG names and arguments, with the global db, the actor and the seams the D1 services leave outside the database bound here once.
import { createLogger } from "@foundry/commons/logger";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { adminSetDeliveryStatus as adminSetD1, grantComplimentaryTiffin as grantD1, isAdminDeliveryStatus, redeliverTrip as redeliverD1 } from "@/lib/deliveries/deliveries.service.d1";
import { refreshStopBestEffort, removeStopsBestEffort, restoreStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import { addonWhatsAppMessage } from "@/lib/orders/addon-link-message";
import { setOrderLookOut as lookOutD1 } from "@/lib/orders/look-out.d1";
import { addOrderAddonsD1, cancelAddonPaymentD1, quoteOrderAddonsD1, regenerateAddonPaymentD1, type AddonAdminEnv } from "@/lib/orders/order-addons.d1";
import { cancelOrderAndOpenPayments as cancelOrderD1 } from "@/lib/orders/unpaid-checkouts.d1";
import { getPaymentConfigD1, getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { payLink } from "@/lib/payments/stripe.d1";
import { stripeRuntime } from "@/lib/payments/stripe.d1";
import { taxDepsD1 } from "@/lib/tax/tax-deps.d1";
import { createOrderOutside } from "@/lib/wire/create-order.d1";

export { isAdminDeliveryStatus };
export type { AddonQuote, AddonSelection } from "@/lib/orders/order-addons.d1";
const log = createLogger("order-admin");

const env = (): AddonAdminEnv => ({
  loadSnapshot: async (orgId) => loadCatalogSnapshotD1(db, await getAppSettingsD1(db), orgId),
  paymentConfig: () => getPaymentConfigD1(db),
  tax: taxDepsD1(db, { runtime: stripeRuntime }),
  cancelOpenIntent: (ref) => createOrderOutside().unpaid.cancelOpenIntent(ref),
});

export const setOrderLookOut = (orderId: string, on: boolean, note: string, actorId: string | null) => lookOutD1(db, orderId, on, note, actorId);
export const cancelOrderAndOpenPayments = (orderId: string, actorId: string | null) => cancelOrderD1(db, createOrderOutside().unpaid, orderId, actorId);
export const quoteOrderAddons = (orderId: string, selections: Parameters<typeof quoteOrderAddonsD1>[3], methodId: string) => quoteOrderAddonsD1(db, env(), orderId, selections, methodId);
export const addOrderAddons = async (orderId: string, input: Parameters<typeof addOrderAddonsD1>[3], actorId: string | null) => {
  const r = await addOrderAddonsD1(db, env(), orderId, input, actorId);
  return { ...r, paymentPublicId: r.paymentId };
};
export const regenerateAddonPayment = async (paymentId: string, actorId: string | null) => {
  const r = await regenerateAddonPaymentD1(db, env(), paymentId, actorId);
  return { ...r, paymentPublicId: r.paymentId };
};
export const cancelAddonPayment = (paymentId: string, actorId: string | null) => cancelAddonPaymentD1(db, env(), paymentId, actorId);

export type AddonLinkShare = { paymentPublicId: string; payUrl: string; message: string };
/** The link and WhatsApp text staff share after creating an add-on link. Null instead of throwing: the link is already saved, and an error here would make staff create it twice. */
export async function addonLinkShare(paymentPublicId: string): Promise<AddonLinkShare | null> {
  try {
    const [row] = await db
      .select({ request: s.payments.addonRequest, expiresAt: s.payments.expiresAt, fullName: s.orders.fullName, orderRef: s.orders.deploymentId })
      .from(s.payments)
      .innerJoin(s.orders, eq(s.orders.id, s.payments.orderId))
      .where(eq(s.payments.id, paymentPublicId))
      .limit(1);
    if (!row?.request || row.expiresAt == null) return null;
    const { currency, timezone } = await getAppSettingsD1(db);
    const url = payLink(paymentPublicId);
    return { paymentPublicId, payUrl: url, message: addonWhatsAppMessage({ ...row, request: row.request, expiresAt: row.expiresAt, payUrl: url, currency, timezone }) };
  } catch (e) {
    log.error({ paymentId: paymentPublicId, err: e }, "add-on link share failed");
    return null;
  }
}

const actor = async () => {
  const session = await getSession();
  return { id: session?.user.id ?? null, visible: await resolveSessionVisibleOrgIds(session) };
};
async function orderIdOf(deliveryId: string): Promise<string> {
  const [row] = await db.select({ orderId: s.deliveries.orderId }).from(s.deliveries).where(eq(s.deliveries.id, deliveryId)).limit(1);
  return row?.orderId ?? "";
}

export const adminSetDeliveryStatus = async (deliveryId: string, status: Parameters<typeof adminSetD1>[2], actorId: string | null) => {
  const deps = d1CalendarDeps(db);
  const out = await adminSetD1(db, deliveryId, status, actorId, (await actor()).visible, deps);
  if (out.oldStop) await removeStopsBestEffort(db, [out.oldStop]);
  if (out.resumed) {
    await removeStopsBestEffort(db, out.resumed.oldStops);
    await restoreStopsBestEffort(db, deps, await orderIdOf(deliveryId), out.resumed.restoreDates, actorId);
    for (const id of out.resumed.refreshIds) await refreshStopBestEffort(db, deps, id);
  }
  return out;
};
export const redeliverTrip = (deliveryId: string, actorId: string | null) => redeliverD1(db, deliveryId, actorId, d1CalendarDeps(db));
export const grantComplimentaryTiffin = (
  orderId: string,
  input: { date: string; note: string; notify: boolean; forDeliveryPublicId?: string | null },
  actorId: string | null,
) => grantD1(db, orderId, { date: input.date, note: input.note, notify: input.notify, forDeliveryId: input.forDeliveryPublicId ?? null }, actorId, d1CalendarDeps(db));

// Renewals desk: the reminder, the follow-up status and the activity log, bound to the signed-in staff member.
import { addTrackNote as addNoteD1, logTrackActivity as logActivityD1, setTrackStatus as setStatusD1 } from "@/lib/renewals/renewal-tracking.service.d1";
import { sendRenewalReminderNow as reminderNowD1 } from "@/lib/notifications/renewal-reminder.d1";
const trackActor = async () => {
  const a = await actor();
  return { userId: a.id ?? "", visible: a.visible };
};
export const sendRenewalReminderNow = async (orderId: string) => reminderNowD1(db, { visible: (await actor()).visible }, orderId, { timezone: (await getAppSettingsD1(db)).timezone });
export const setTrackStatus = async (orderId: string, input: Parameters<typeof setStatusD1>[3]) => setStatusD1(db, await trackActor(), orderId, input);
export const addTrackNote = async (orderId: string, note: string, nextFollowUpAt?: number) => addNoteD1(db, await trackActor(), orderId, note, nextFollowUpAt);
export const logTrackActivity = async (orderId: string, input: Parameters<typeof logActivityD1>[3]) => logActivityD1(db, await trackActor(), orderId, input);
