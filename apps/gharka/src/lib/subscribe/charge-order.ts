import type { CardPayResult } from "@foundry/payments/stripe/react";
import { formatAed } from "../plan-builder";

/** Saves the order when the customer pays, then charges it. The server charges what the order owes, so a sum the customer has not seen is shown first, never charged. */
export async function chargeOrder<T extends { id: string; dueAed: number }>({ save, shownAed, charge }: { save: () => Promise<T | string>; shownAed: number; charge: (orderId: string) => Promise<CardPayResult> }): Promise<CardPayResult> {
  const order = await save();
  if (typeof order === "string") return { kind: "failed", message: order };
  if (order.dueAed !== shownAed) return { kind: "failed", message: `Your total is now ${formatAed(order.dueAed)}. Nothing was charged. Check it, then pay again.` };
  return charge(order.id);
}
