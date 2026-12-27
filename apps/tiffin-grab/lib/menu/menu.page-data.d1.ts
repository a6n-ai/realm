import { zonedDateIso } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import type { PlanType } from "@/db/schema/enums";
import { requestNow } from "@/lib/dates/request-now";
import { myDeliveries } from "@/lib/deliveries/customer-deliveries.service.d1";
import { browsePublishedWeekD1 } from "@/lib/menu/browse-published-week.d1";
import { foldPicks, popularSince, weekEnd } from "@/lib/menu/customer-week";
import { menuPublicD1 } from "@/lib/menu/menu-public.d1";
import { customerFoodCategoryD1 } from "@/lib/mode/customer-modes.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeCustomerMenu } from "./menu.shape";

/** The customer's weekly menu for the given user; their delivery rows stay here, only the built days travel. */
export async function menuPageDataD1(db: Db, userId: string, weekParam: string | undefined, mode: PlanType) {
  const { timezone } = await getAppSettingsD1(db);
  const now = requestNow();
  // Today is fixed here in the app timezone, so the client never reads the clock for it.
  const today = zonedDateIso(now, timezone);
  // The mode picks the template; the customer's own category within it picks the menu (a Jain customer sees Jain).
  const category = await customerFoodCategoryD1(db, userId, mode);
  const { week, scope, scopes } = await browsePublishedWeekD1(db, now, timezone, weekParam === "next" ? "next" : "this", category);
  if (!week) return { released: false as const };
  const [mine, picks] = await Promise.all([
    myDeliveries(db, userId, week.weekStart, weekEnd(week.weekStart), mode, category),
    menuPublicD1(db).dishPickCounts(popularSince(week.weekStart), mode).then(foldPicks),
  ]);
  return shapeCustomerMenu({ week, scope, scopes, mine, picks, today, now });
}
