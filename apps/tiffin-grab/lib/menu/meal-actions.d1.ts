import { NotFoundError } from "@foundry/commons";
import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { chunks } from "@/lib/menu/batch.d1";
import { setSelection } from "@/lib/menu/selections.service.d1";
import { assertCanManageOrder, assertOrderUnlocked, type Caller } from "@/lib/orders/access.d1";

export type PickItem = {
  menuWeekId: string;
  dayOfWeek: DayOfWeek;
  slot: string;
  personIndex: number;
  pickIndex?: number;
  dishId: string;
};

export async function saveMyMealSelections(
  db: Db,
  caller: Caller,
  input: { orderId: string; picks: PickItem[] },
  now = Date.now(),
): Promise<{ saved: number }> {
  if (!input.picks || input.picks.length === 0) {
    return { saved: 0 };
  }
  if (!caller.userId) throw new NotFoundError("Not signed in");
  await assertCanManageOrder(db, input.orderId, caller);
  await assertOrderUnlocked(db, input.orderId, caller.staff);

  const [order] = await db.select().from(s.orders).where(eq(s.orders.id, input.orderId)).limit(1);
  if (!order) throw new NotFoundError("Subscription not found");

  const weekIds = [...new Set(input.picks.map((p) => p.menuWeekId))];
  const weeks = (await Promise.all(chunks(weekIds).map((c) => db.select().from(s.menuWeeks).where(inArray(s.menuWeeks.id, c))))).flat();
  const weeksById = new Map(weeks.map((w) => [w.id, w]));

  for (const pick of input.picks) {
    const week = weeksById.get(pick.menuWeekId);
    if (!week) throw new NotFoundError("Menu week not found");
    await setSelection(db, {
      order,
      menuWeek: week,
      dayOfWeek: pick.dayOfWeek,
      slot: pick.slot,
      personIndex: pick.personIndex,
      pickIndex: pick.pickIndex ?? 1,
      dishPublicId: pick.dishId,
      actorId: caller.userId,
      now,
    });
  }

  return { saved: input.picks.length };
}
