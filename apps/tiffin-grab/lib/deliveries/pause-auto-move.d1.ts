import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export { setAutoMovePaused } from "./calendar/pause-lapse";
export {
  moveLapsedPausesToEnd,
  movePausedTiffinsToEnd,
  nextEndOfPlanDate,
  type MoveToEndResult,
} from "./calendar/pause-move";

export async function autoMovePausedOn(db: Db, orderId: string): Promise<boolean> {
  const [row] = await db.select({ on: s.orders.autoMovePaused }).from(s.orders).where(eq(s.orders.id, orderId)).limit(1);
  return row?.on ?? false;
}
