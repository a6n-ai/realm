"use server";

import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { moveMissedDelivery, reconcileMissedDeliveries } from "@/lib/deliveries/missed-deliveries.service";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { orderAction } from "@/lib/orders/order-action.d1";

export async function reconcileMissedAction(): Promise<ActionResult> {
  return staffAction(
    { guard: { order: ["write"] }, revalidate: ["/dashboard/orders", "/dashboard/dispatch", ["/me", "layout"]] },
    async () => {
      const visible = await resolveSessionVisibleOrgIds(await getSession());
      const r = await reconcileMissedDeliveries(visible, await currentUserId());
      if (r.days === 0) return "Nothing to reconcile";
      return `Checked ${r.days} day${r.days === 1 ? "" : "s"} with OptimoRoute: ${r.delivered} confirmed delivered, ${r.notDelivered} not delivered (on hold), ${r.stillMissed} still missed`;
    },
  );
}

/** Did not go out: hold the day and move its tiffin to `date` (the order page's Move, same rules). */
export async function moveMissedAction(deliveryPublicId: string, date: string): Promise<ActionResult> {
  return orderAction({ guard: { order: ["write"] }, delivery: deliveryPublicId, revalidate: [["/dashboard/orders", "layout"], ["/me", "layout"]] }, async () => {
    const { carriedOn } = await moveMissedDelivery(deliveryPublicId, date, await currentUserId());
    return `Moved to ${carriedOn}`;
  });
}
