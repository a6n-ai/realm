import { loadHealthDishes } from "@/lib/landing/health-dishes";
import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { buildWeekBoard } from "@/lib/landing/week-board";
import { getAppSettings } from "@/lib/settings";
import { menuService } from "@/lib/menu/menu.service";

export async function healthMenuPageData(organizationId: string | null) {
  const [pub, { timezone }, dishes] = await Promise.all([menuService.getPublishedWeek("healthy", undefined, organizationId), getAppSettings(), loadHealthDishes(organizationId)]);
  const { days, rows } = pub ? buildWeekBoard(pub, timezone, await menuService.dishPickCounts(popularSince(pub.weekStart), "healthy").then(foldPicks)) : { days: [], rows: [] };
  const tiers = days.map((d) => ({ key: d.key, label: d.label, short: d.short, date: d.date, today: d.today, popular: d.popular ?? [], tiers: rows.filter((r) => (d.dishes[r]?.length ?? 0) > 0).map((r) => ({ row: r, dishes: d.dishes[r]! })) }));
  return { weekStart: pub?.weekStart ?? null, days: tiers, dishes, meals: pub?.ordering === "quantity" };
}
