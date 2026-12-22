import type { Bound } from "@/lib/runtime/bound";
import { slotTone } from "@/components/dashboard/analytics/chart-math";
import { dietOrder, tierOrder } from "@/lib/analytics/products.service.pure";
import type { revenueTotals } from "@/lib/analytics/metrics/money.d1";
import type { getAddonSales, getPaidByTier, getPaidByTierAndDiet, getPickers, getProductSales, getProductStats, getSizeSales, getTopDishes } from "@/lib/analytics/products.service.d1";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { buildSizeTreemap, type SizeMetric } from "@/lib/analytics/size-treemap";
import type { getMoneyFormatter } from "@/lib/wire/settings.d1";
import { round2 } from "@foundry/commons/util/money";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

/** What this page reads, so one body of logic serves both the Postgres and the D1 store. */
export type Deps = {
  getAddonSales: Bound<typeof getAddonSales>;
  getMoneyFormatter: typeof getMoneyFormatter;
  getPaidByTier: Bound<typeof getPaidByTier>;
  getPaidByTierAndDiet: Bound<typeof getPaidByTierAndDiet>;
  getPickers: Bound<typeof getPickers>;
  getProductSales: Bound<typeof getProductSales>;
  getProductStats: Bound<typeof getProductStats>;
  getSizeSales: Bound<typeof getSizeSales>;
  getTopDishes: Bound<typeof getTopDishes>;
  revenueTotals: Bound<typeof revenueTotals>;
};


// The caller has already passed order:read. Money needs finance:read too: without it the money query is not run and no
// amount is returned.
function productsSources(d: Deps, scope: AnalyticsScope, finance: boolean) {
  return {
    scope,
    finance,
    stats: once(() => d.getProductStats(scope)),
    sizes: once(() => d.getSizeSales(scope)),
    sales: once(() => d.getProductSales(scope)),
  };
}
type Sources = ReturnType<typeof productsSources>;

const METRICS: { value: SizeMetric; label: string }[] = [
  { value: "revenue", label: "Revenue" },
  { value: "tiffins", label: "Tiffins" },
];
const TIER_SLOTS = ["budget", "medium", "premium", "custom"];
// Catalog plan lengths (duration_packages), pinned so a length keeps its colour across ranges.
const WEEK_SLOTS = ["1", "2", "4", "8", "12"];

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const weeksLabel = (w: number) => `${w} ${w === 1 ? "week" : "weeks"}`;

async function productsContext(d: Deps, { stats, sizes }: Sources) {
  const [s, sales] = await Promise.all([stats(), sizes()]);
  const tiffins = sales.reduce((n, r) => n + r.tiffins, 0);
  return `${s.totalSelections.toLocaleString()} dish picks across ${tiffins.toLocaleString()} tiffins delivered. Picks show what customers chose, not everything served.`;
}

async function productsStats(d: Deps, { scope, finance, sizes }: Sources): Promise<StatWire[]> {
  const money = await d.getMoneyFormatter();
  const [sales, totals, pickers] = await Promise.all([sizes(), finance ? d.revenueTotals(scope) : null, d.getPickers(scope)]);
  const tiffins = sales.reduce((s, r) => s + r.tiffins, 0);
  const top = sales.filter((r) => !r.custom && r.revenue > 0).sort((a, b) => b.revenue - a.revenue)[0];
  const perTiffin: StatWire[] = totals
    ? [
        {
          label: "Net revenue per tiffin",
          value: tiffins === 0 ? "—" : money(totals.net / tiffins),
          hint: `Net revenue ${DATE_BASIS_LABEL.money} ÷ tiffins ${DATE_BASIS_LABEL.deliveries}`,
          badge: "Average",
          badgeTone: "neutral",
        },
      ]
    : [];
  return [
    { label: "Tiffins delivered", value: tiffins, hint: `Scheduled tiffins, ${DATE_BASIS_LABEL.deliveries}`, badge: "Units", badgeTone: "neutral" },
    ...perTiffin,
    { label: "Top meal size", value: top?.size ?? "—", hint: `Most net revenue ${DATE_BASIS_LABEL.money}; custom sizes left out`, valueSize: "label", badge: "Top", badgeTone: "ok" },
    {
      label: "Customers who picked dishes",
      value: `${pickers.pickers.toLocaleString()} of ${pickers.customers.toLocaleString()}`,
      hint: `Customers with picks on orders ${DATE_BASIS_LABEL.orders} · customers with deliveries ${DATE_BASIS_LABEL.deliveries}`,
      valueSize: "label",
      badge: "Picks",
      badgeTone: "brand",
    },
  ];
}

/** One plan-and-size tree per metric the viewer may see; both travel so the toggle needs no fetch. */
async function productsSizes(d: Deps, { finance, sizes }: Sources) {
  const sales = await sizes();
  return METRICS.filter((m) => m.value !== "revenue" || finance).map((m) => ({ ...m, tree: buildSizeTreemap(sales, m.value, dietOrder) }));
}

async function productsTiers(d: Deps, { scope, finance }: Sources) {
  if (!finance) return null;
  const rows = await d.getPaidByTier(scope);
  return rows.map((r) => ({ label: r.tier, value: r.paid, tone: slotTone(r.key, TIER_SLOTS) }));
}

async function productsTierByDiet(d: Deps, { scope, finance }: Sources) {
  if (!finance) return null;
  const rows = await d.getPaidByTierAndDiet(scope);
  const diets = [...new Set(rows.map((r) => r.diet))].sort(dietOrder);
  const tiers = [...new Map(rows.map((r) => [r.tierKey, r.tier])).entries()].sort(([a], [b]) => tierOrder(a, b)).map(([, label]) => label);
  return { rows: tiers, columns: diets, cells: tiers.map((tier) => diets.map((d) => rows.find((r) => r.tier === tier && r.diet === d)?.paid ?? null)) };
}

async function productsAddons(d: Deps, { scope, finance }: Sources) {
  if (!finance) return null;
  const rows = await d.getAddonSales(scope);
  return {
    parts: rows.map((r) => ({ label: r.name, value: r.amount })),
    list: rows.map((r) => ({ label: r.name, value: r.amount, meta: `${r.qty.toLocaleString()} sold` })),
  };
}

async function productsLengths(d: Deps, { finance, sales }: Sources) {
  if (!finance) return null;
  const money = await d.getMoneyFormatter();
  const byWeeks = new Map<number, { orders: number; revenue: number }>();
  for (const r of await sales()) {
    const b = byWeeks.get(r.weeks) ?? { orders: 0, revenue: 0 };
    b.orders += r.orders;
    b.revenue += r.revenue;
    byWeeks.set(r.weeks, b);
  }
  const rows = [...byWeeks.entries()].sort(([a], [b]) => a - b);
  return {
    parts: rows.map(([w, b]) => ({ label: weeksLabel(w), value: b.orders, tone: slotTone(String(w), WEEK_SLOTS) })),
    list: rows.map(([w, b]) => ({ label: weeksLabel(w), value: b.orders, meta: `${money(b.revenue)} net revenue` })),
  };
}

async function productsSales(d: Deps, { finance, sales }: Sources) {
  const money = await d.getMoneyFormatter();
  const all = await sales();
  if (all.length === 0) return null;
  const sum = (k: "orders" | "revenue") => round2(all.reduce((t, r) => t + r[k], 0));
  const orders = plural(sum("orders"), "order", "orders");
  return {
    items: all.slice(0, 10).map((r, i) => ({
      rank: i + 1,
      title: `${r.size} · ${weeksLabel(r.weeks)}`,
      value: plural(r.orders, "order", "orders"),
      meta: finance ? [`${money(r.revenue)} net revenue`] : undefined,
    })),
    more: Math.max(0, all.length - 10),
    total: finance ? `${orders} · ${money(sum("revenue"))}` : orders,
  };
}

async function productsDishes(d: Deps, { scope }: Sources) {
  const rows = await d.getTopDishes(500, scope);
  if (rows.length === 0) return null;
  const total = rows.reduce((s, r) => s + r.n, 0);
  const plans = [...new Set(rows.map((r) => r.plan))].sort(dietOrder);
  const top = rows.toSorted((a, b) => b.n - a.n).slice(0, 10);
  return {
    plans,
    items: top.map((r, i) => ({
      rank: i + 1,
      title: r.dish,
      value: plural(r.n, "pick", "picks"),
      meta: [`${total > 0 ? Math.round((r.n / total) * 100) : 0}% of picks${r.category ? ` · ${r.category}` : ""}`],
      plan: plans.indexOf(r.plan),
    })),
    more: rows.length - top.length,
  };
}

/** The page's data over whichever store `deps` read. */
export const productsWith = (d: Deps) => {
  const bind = <A extends unknown[], R>(f: (d: Deps, ...a: A) => R) => (...a: A): R => f(d, ...a);
  return {
    productsSources: bind(productsSources),
    productsContext: bind(productsContext),
    productsStats: bind(productsStats),
    productsSizes: bind(productsSizes),
    productsTiers: bind(productsTiers),
    productsTierByDiet: bind(productsTierByDiet),
    productsAddons: bind(productsAddons),
    productsLengths: bind(productsLengths),
    productsSales: bind(productsSales),
    productsDishes: bind(productsDishes),
  };
};

export type ProductsPage = ReturnType<typeof productsWith>;
