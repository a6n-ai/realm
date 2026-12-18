// Staff payment and missed-delivery admin with the PG names and arguments: the global db, the actor and the seams the D1 services leave outside the database are bound here.
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { sendPaymentReminderLink } from "@/lib/auth/invite-links.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { moveMissedDelivery as moveMissedD1, reconcileMissedDeliveries as reconcileD1 } from "@/lib/deliveries/missed-deliveries.service.d1";
import { sendPaymentReminder as reminderD1 } from "@/lib/payments/payment-reminder.d1";
import { getPaymentConfigD1 } from "@/lib/settings/settings.d1";

const who = async () => {
  const session = await getSession();
  return { userId: session?.user.id ?? "", visible: await resolveSessionVisibleOrgIds(session) };
};

/** Staff-triggered only, never scheduled. Callers must authorize first. The actor is the signed-in staff member. */
export async function sendPaymentReminder(orderId: string, paymentId: string, _actorId?: unknown): Promise<void> {
  return reminderD1(db, await who(), orderId, paymentId, { cfg: await getPaymentConfigD1(db), sendLink: sendPaymentReminderLink });
}

// OptimoRoute is off on D1, so a reconcile finds nothing installed and only counts what is still missed.
export async function reconcileMissedDeliveries(_visible: unknown, actorId: string | null) {
  return reconcileD1(db, (await who()).visible, actorId, { isInstalled: async () => false, pullCompletions: async () => ({ outcomes: [] }) });
}

export async function moveMissedDelivery(deliveryId: string, date: string, actorId: string | null) {
  return moveMissedD1(db, deliveryId, date, actorId, (await who()).visible, d1CalendarDeps(db));
}
