import { getOrderCostReport } from "@/lib/analytics/order-weeks.service";
import { navScope, revenueShortfall, type Grain } from "@/lib/analytics/profitability";
import { getProfitabilityReport } from "@/lib/analytics/profitability.service";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { buildProfitWaterfall } from "@/lib/analytics/waterfall";
import { currentMonth, monthBounds } from "@/lib/dates/epoch-window";
import { requestNow } from "@/lib/dates/request-now";
import { getMoneyFormatter } from "@/lib/settings";
import { isoDateInZone } from "@foundry/commons/util/dates";
import { round2 } from "@foundry/commons/util/money";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

// The profitability tab's sections, shared by both apps. The caller has already passed finance:read.
function parseGrain(raw: string | undefined): Grain {
  if (raw === "weekly" || raw === "monthly" || raw === "daily") return raw;
  return "daily";
}

function parseMonth(raw: string | undefined, fallback: string): string {
  return raw && /^\d{4}-\d{2}$/.test(raw) ? raw : fallback;
}

export function profitabilityView(base: AnalyticsScope, sp: Record<string, string | undefined>) {
  const grain = parseGrain(sp.view);
  // GrainNav writes ?view=&month= with no from/to; an explicit date filter wins over it, and the
  // month control then shows the filter's last month rather than the current one.
  const explicit = sp.from != null || sp.to != null || sp.range != null;
  const month = explicit ? isoDateInZone(base.toMs, base.tz).slice(0, 7) : parseMonth(sp.month, currentMonth(base.tz));
  return { month, grain, scope: navScope(base, explicit, month, grain) };
}
type View = ReturnType<typeof profitabilityView>;

function orderCostRange(view: View, from: string, to: string) {
  // A 12-month range would be ~52 tables; the monthly view lists the selected month only.
  if (view.grain !== "monthly") return { from, to };
  const m = monthBounds(view.month);
  return { from: m.from > from ? m.from : from, to: m.to < to ? m.to : to };
}

export function profitabilitySources(view: View) {
  const report = once(() => getProfitabilityReport({ month: view.month, grain: view.grain, scope: view.scope }));
  const orderCosts = once(async () => {
    const r = await report();
    const range = orderCostRange(view, r.from, r.to);
    return { range, ...(await getOrderCostReport(view.scope, range.from, range.to)) };
  });
  return { view, report, orderCosts };
}
type Sources = ReturnType<typeof profitabilitySources>;

export async function profitabilityNav({ report }: Sources) {
  const { grain, month } = await report();
  return { view: grain, month };
}

export const profitabilityAssumptions = async ({ report }: Sources) => (await report()).assumptions;

const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);

export async function profitabilityHeadline({ view, report }: Sources): Promise<StatWire[]> {
  const [r, money] = await Promise.all([report(), getMoneyFormatter()]);
  const { kpis, costParts } = r;
  const free = r.free.tiffins;
  const toDate = r.to > isoDateInZone(requestNow(), view.scope.tz);
  const rangeHint = toDate ? `${r.from} to ${r.to}, to date` : `${r.from} to ${r.to}`;
  const shortfall = revenueShortfall(kpis);
  const fixed = round2(costParts.filter((c) => c.label === "Marketing" || c.label === "Salaries").reduce((s, c) => s + c.value, 0));
  const lines = (rows: [string, string][]) => rows.map(([label, value]) => ({ label, value }));

  return [
    {
      label: "Revenue earned",
      value: money(kpis.revenue),
      hint: `Paid tiffins delivered, excl. tax, after all discounts. ${rangeHint}.`,
      badge: "Delivered",
      badgeTone: "ok",
      lines: lines([
        ["List price", money(kpis.listValue)],
        ["Plan and other discounts", `−${money(kpis.planDiscounts)}`],
        ["Coupons", `−${money(kpis.coupons)}`],
        ...(Math.abs(shortfall) >= 1 ? [["Part paid and refunds", money(-shortfall)] as [string, string]] : []),
        ...(kpis.unpaidRevenue > 0 ? [["Not paid yet", money(kpis.unpaidRevenue)] as [string, string]] : []),
      ]),
    },
    {
      label: "Total costs",
      value: money(kpis.costs),
      hint: "Food from cost rates, the rest from your cost assumptions.",
      badge: "Assumed",
      badgeTone: "neutral",
      lines: lines(costParts.filter((c) => c.value !== 0).map((c) => [c.label, money(c.value)])),
    },
    {
      label: "Net profit",
      value: money(kpis.profit),
      hint: `Revenue earned minus total costs${toDate ? ", to date" : ""}.`,
      tone: kpis.profit < 0 ? "bad" : "ok",
      badge: kpis.profit < 0 ? "Loss" : "Net",
      badgeTone: kpis.profit < 0 ? "warn" : "ok",
      lines: lines([
        ["Gross profit, before fixed costs", money(round2(kpis.profit + fixed))],
        ["Profit margin", pct(kpis.marginPct)],
      ]),
    },
    {
      label: "Profit per tiffin",
      value: kpis.profitPerTiffin == null ? "—" : money(kpis.profitPerTiffin),
      hint: `Net profit divided by delivered tiffins${toDate ? ", to date" : ""}.`,
      tone: kpis.profitPerTiffin != null && kpis.profitPerTiffin < 0 ? "bad" : undefined,
      badge: "Per tiffin",
      badgeTone: "brand",
      lines: lines([
        ["Delivered tiffins", String(kpis.tiffins)],
        ...(free > 0 ? [["Of which free", String(free)] as [string, string]] : []),
      ]),
    },
  ];
}

export async function profitabilityMigrated({ report }: Sources) {
  const { migratedTiffinsExcluded: n, migratedAddonPayments: addons } = await report();
  const parts = [
    n > 0 ? `${n} ${n === 1 ? "tiffin" : "tiffins"} from orders migrated from the old site ${n === 1 ? "is" : "are"} not counted (paid on the old site, no price stored).` : null,
    addons > 0 ? "Add-on payments on these orders are also not counted in earned revenue." : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

export async function profitabilityUnrated({ report }: Sources) {
  const { tiffinsWithoutRate: n, unratedCategories } = await report();
  if (n <= 0) return null;
  const shown = Math.max(1, Math.round(n));
  return `${shown} ${shown === 1 ? "tiffin has" : "tiffins have"} items without a cost rate${unratedCategories.length ? ` (${unratedCategories.join(", ")})` : ""}. `;
}

export async function profitabilityCards({ report, orderCosts }: Sources) {
  const r = await report();
  const ordersByDay = r.grain === "daily" ? (await orderCosts()).byDay : {};
  return { rows: r.rows, grain: r.grain, from: r.from, to: r.to, ordersByDay };
}

export const profitabilityTrend = async ({ report }: Sources) => (await report()).trend;

export async function profitabilityCosts({ report }: Sources) {
  const r = await report();
  return buildProfitWaterfall(r.kpis, r.costParts, r.free);
}

export async function profitabilityOrderWeeks({ report, orderCosts }: Sources) {
  const [r, { range, weeks }] = await Promise.all([report(), orderCosts()]);
  // Net profit belongs under the table only when the table covers the same days as the cards.
  const whole = range.from === r.from && range.to === r.to;
  return { weeks, netProfit: whole ? r.kpis.profit : undefined };
}
