import { foldPicks, popularSince } from "@/lib/menu/customer-week";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { lowestRate } from "@/lib/landing/live-figures";
import { buildWeekBoard } from "@/lib/landing/week-board";
import { getAppSettings } from "@/lib/settings";
import { menuService } from "@/lib/menu/menu.service";
import { breadcrumbJsonLd, jsonLdScript, menuJsonLd } from "@/lib/landing/business-jsonld";
import { publicOrigin } from "@/lib/routing/apex";


export async function menuPageData(organizationId: string | null) {
  const [pub, { timezone, currency }, catalog] = await Promise.all([menuService.getPublishedWeek("tiffin", undefined, organizationId), getAppSettings(), loadCatalogSnapshot(organizationId)]);
  const fromRate = lowestRate(catalog);
  const { days, rows, weekend } = pub ? buildWeekBoard(pub, timezone, await menuService.dishPickCounts(popularSince(pub.weekStart), "tiffin").then(foldPicks)) : { days: [], rows: [], weekend: null };

  const tiffinDays = days.map((d) => ({ key: d.key, label: d.label, short: d.short, date: d.date, today: d.today, popular: d.popular ?? [], nutrition: d.nutrition ?? {}, tiers: rows.filter((r) => (d.dishes[r]?.length ?? 0) > 0).map((r) => ({ row: r, dishes: d.dishes[r]! })) }));

  const dishNames = [
    ...new Set([
      ...days.flatMap((d) => Object.values(d.dishes).flat()),
      ...(weekend?.dishes ?? []),
    ]),
  ];

  const origin = publicOrigin();
  // Built here: the public origin is the server's to know.
  const schemas = [breadcrumbJsonLd(origin, "Menu", "/menu"), pub ? menuJsonLd(days, origin) : null].flatMap((d) => (d ? [jsonLdScript(d)] : []));
  return { weekStart: pub?.weekStart ?? null, days, rows, weekend, tiffinDays, dishNames, fromRate, currency, schemas };
}
