// Staff payment and missed-delivery admin with the PG names and arguments: the global db, the actor and the seams the D1 services leave outside the database are bound here.
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { sendPaymentReminderLink } from "@/lib/auth/invite-links.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { pullCompletions } from "@/lib/optimoroute/completions.d1";
import { refreshStopBestEffort, removeStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import { isInstalled } from "@/lib/wire/config-modules.d1";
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

export async function reconcileMissedDeliveries(_visible: unknown, actorId: string | null) {
  return reconcileD1(db, (await who()).visible, actorId, { isInstalled: () => isInstalled("optimoroute"), pullCompletions: (date, actor) => pullCompletions(db, date, actor) });
}

export async function moveMissedDelivery(deliveryId: string, date: string, actorId: string | null) {
  const deps = d1CalendarDeps(db);
  const out = await moveMissedD1(db, deliveryId, date, actorId, (await who()).visible, deps);
  if (out.oldStop) await removeStopsBestEffort(db, [out.oldStop]);
  for (const id of out.refreshIds) await refreshStopBestEffort(db, deps, id);
  return out;
}
