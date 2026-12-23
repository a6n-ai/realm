import type { CatalogSnapshot } from "@/lib/catalog/types";
import { lowestRate } from "@/lib/landing/live-figures";
import { buildWeekBoard } from "@/lib/landing/week-board";
import { breadcrumbJsonLd, jsonLdScript, menuJsonLd } from "@/lib/landing/business-jsonld";
import { publicOrigin } from "@/lib/routing/apex";

type Published = Parameters<typeof buildWeekBoard>[0];
type PickCounts = Parameters<typeof buildWeekBoard>[2];

export function shapeMenuPage({ pub, picks, timezone, currency, catalog }: { pub: Published | null; picks: PickCounts | null; timezone: string; currency: string; catalog: CatalogSnapshot }) {
  const fromRate = lowestRate(catalog);
  const { days, rows, weekend } = pub && picks ? buildWeekBoard(pub, timezone, picks) : { days: [], rows: [], weekend: null };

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
