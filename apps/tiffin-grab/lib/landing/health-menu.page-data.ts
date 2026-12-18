import { loadHealthDishes } from "@/lib/landing/health-dishes";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { menuService } from "@/lib/menu/menu.service";
import { shapeHealthMenu } from "./health.shape";

export async function healthMenuPageData(organizationId: string | null) {
  const [pub, { timezone }, dishes] = await Promise.all([menuService.getPublishedWeek("healthy", undefined, organizationId), getAppSettings(), loadHealthDishes(organizationId)]);
  const picks = pub ? await menuService.dishPickCounts(popularSince(pub.weekStart), "healthy").then(foldPicks) : null;
  return shapeHealthMenu(pub, picks, timezone, dishes);
}
