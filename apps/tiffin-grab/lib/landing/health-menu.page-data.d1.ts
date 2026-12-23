import type { Db } from "@/db/d1/client";
import { loadHealthDishesD1 } from "@/lib/landing/health-dishes.d1";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { menuPublicD1 } from "@/lib/menu/menu-public.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeHealthMenu } from "./health.shape";

export async function healthMenuPageDataD1(db: Db, organizationId: string | null) {
  const menu = menuPublicD1(db);
  const [pub, { timezone }, dishes] = await Promise.all([menu.getPublishedWeek("healthy", undefined, organizationId), getAppSettingsD1(db), loadHealthDishesD1(db, organizationId)]);
  const picks = pub ? await menu.dishPickCounts(popularSince(pub.weekStart), "healthy").then(foldPicks) : null;
  return shapeHealthMenu(pub, picks, timezone, dishes);
}
