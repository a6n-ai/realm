import { ValidationError } from "@foundry/commons";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isPlanClosed } from "./plan-editable.pure";

export { isPlanClosed } from "./plan-editable.pure";

/** Loads the order and refuses when it is missing, cancelled or completed; each caller passes its own message. */
export async function assertPlanEditable(db: Db, orderId: string, message: string) {
  const [order] = await db.select().from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  if (!order || isPlanClosed(order)) throw new ValidationError(message);
  return order;
}
