import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { aed, paidRows } from "./money";
import { orderFilter, type Scope } from "./scope";
import { buildSizeTreemap, type SizeMetric, type SizeSale } from "./size-treemap";

/** The columns every query here groups by: what was sold, as the order records it. */
type Sold = { sizeId: string | null; planKey: string; tier: string; days: number };
const SOLD = sql.raw("o.meal_size_id AS sizeId, o.plan_key AS planKey, o.tier, o.days");
const GROUP = sql.raw("o.meal_size_id, o.plan_key, o.tier, o.days");

const METRIC_LABEL: Record<SizeMetric, string> = { revenue: "Revenue", tiffins: "Tiffins" };

function sumBy<T>(rows: T[], key: (r: T) => string, value: (r: T) => number): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(key(r), (out.get(key(r)) ?? 0) + value(r));
  return out;
}

/** `money` is the viewer's payment:read. Without it the money query is not run and no amount is in the result. */
export async function productsReport(db: CrmDb, org: string, scope: Scope, money: boolean) {
  const created = sql`o.organization_id = ${org} AND o.created_at >= ${scope.fromMs} AND o.created_at <= ${scope.toMs}${orderFilter(scope)}`;
  const live = sql`${created} AND o.status != 'cancelled'`;
  // Picks still count on a cancelled order that was paid for: it ran.
  const ran = sql`${created} AND (o.status != 'cancelled' OR o.payment_status = 'paid')`;
  // A tiffin is delivered once its day has come.
  const delivered = sql`FROM deliveries dl JOIN orders o ON o.id = dl.order_id AND o.organization_id = dl.organization_id
    WHERE dl.organization_id = ${org} AND dl.status = 'scheduled' AND dl.date >= ${scope.from} AND dl.date <= ${scope.to < scope.today ? scope.to : scope.today}${orderFilter(scope)}`;
  const picked = sql`FROM meal_selections s JOIN orders o ON o.id = s.order_id AND o.organization_id = s.organization_id`;

  const [orderRows, tiffinRows, moneyRows, sizeRows, planRows, tierRows, dishes, [pickers], [customers]] = await Promise.all([
    db.all<Sold & { n: number }>(sql`SELECT ${SOLD}, count(*) AS n FROM orders o WHERE ${live} GROUP BY ${GROUP}`),
    db.all<Sold & { n: number }>(sql`SELECT ${SOLD}, count(*) AS n ${delivered} GROUP BY ${GROUP}`),
    // The payment method filter belongs to the Revenue tab.
    money
      ? db.all<Sold & { fils: number }>(sql`SELECT ${SOLD}, sum(r.net) AS fils
          FROM (${paidRows(org, { ...scope, method: undefined })}) r JOIN orders o ON o.id = r.order_id AND o.organization_id = ${org} GROUP BY ${GROUP}`)
      : Promise.resolve([]),
    db.all<{ id: string; name: string; custom: number }>(sql`SELECT id, name, custom FROM meal_sizes WHERE organization_id = ${org}`),
    db.all<{ key: string; name: string; vegOnly: number }>(sql`SELECT key, name, veg_only AS vegOnly FROM plans WHERE organization_id = ${org} ORDER BY sort_order, name`),
    db.all<{ key: string; name: string }>(sql`SELECT key, name FROM portion_sizes WHERE organization_id = ${org} ORDER BY sort_order, name`),
    db.all<{ dish: string; category: string | null; n: number }>(sql`SELECT d.name AS dish, min(c.label) AS category, count(*) AS n ${picked}
      JOIN dishes d ON d.id = s.dish_id AND d.organization_id = s.organization_id
      LEFT JOIN dish_categories c ON c.id = s.category_id AND c.organization_id = s.organization_id
      WHERE s.organization_id = ${org} AND ${ran} GROUP BY d.name ORDER BY n DESC, d.name`),
    db.all<{ n: number }>(sql`SELECT count(DISTINCT o.customer_id) AS n ${picked} WHERE s.organization_id = ${org} AND ${ran}`),
    db.all<{ n: number }>(sql`SELECT count(DISTINCT o.customer_id) AS n ${delivered}`),
  ]);

  const sizes = new Map(sizeRows.map((r) => [r.id, r]));
  const plans = new Map(planRows.map((r, i) => [r.key, { ...r, order: i }]));
  const planName = (key: string) => plans.get(key)?.name ?? key;
  const planOrder = new Map(planRows.map((r, i) => [r.name, i]));
  const byPlan = (a: string, b: string) => (planOrder.get(a) ?? planRows.length) - (planOrder.get(b) ?? planRows.length) || a.localeCompare(b);
  const sizeName = (r: Sold) => sizes.get(r.sizeId ?? "")?.name ?? "No meal size";
  const isCustom = (r: Sold) => !!sizes.get(r.sizeId ?? "")?.custom;

  const tiffins = tiffinRows.reduce((s, r) => s + r.n, 0);
  const net = moneyRows.reduce((s, r) => s + r.fils, 0);

  // One row per plan and meal size, from whichever of money and tiffins has it.
  const bySize = new Map<string, SizeSale>();
  const sizeRow = (r: Sold) => {
    const id = `${r.planKey}|${r.sizeId}`;
    const row = bySize.get(id) ?? { plan: planName(r.planKey), size: sizeName(r), custom: isCustom(r), revenue: 0, tiffins: 0 };
    bySize.set(id, row);
    return row;
  };
  for (const r of moneyRows) sizeRow(r).revenue += r.fils / 100;
  for (const r of tiffinRows) sizeRow(r).tiffins += r.n;
  const sizeSales = [...bySize.values()];

  const metrics: SizeMetric[] = money ? ["revenue", "tiffins"] : ["tiffins"];
  const trees = metrics.map((value) => ({ value, label: METRIC_LABEL[value], tree: buildSizeTreemap(sizeSales, value, byPlan) }));
  const diet = metrics.map((value) => {
    const sum = sumBy([...moneyRows.map((r) => ({ ...r, revenue: r.fils / 100, tiffins: 0 })), ...tiffinRows.map((r) => ({ ...r, revenue: 0, tiffins: r.n }))], (r) => (plans.get(r.planKey)?.vegOnly ? "veg" : "other"), (r) => r[value]);
    const parts = [
      { label: "Veg only", value: Math.round((sum.get("veg") ?? 0) * 100) / 100 },
      { label: "Includes non-veg", value: Math.round((sum.get("other") ?? 0) * 100) / 100 },
    ];
    return { value, label: METRIC_LABEL[value], parts: parts.filter((p) => p.value > 0) };
  });

  const tierOf = (r: Sold) => (isCustom(r) ? "custom" : r.tier);
  const tierKeys = [...tierRows.map((t) => t.key), "custom"];
  const tierName = (key: string) => (key === "custom" ? "Custom" : (tierRows.find((t) => t.key === key)?.name ?? key));
  const paidTiers = [...new Set(moneyRows.map(tierOf))].sort((a, b) => tierKeys.indexOf(a) - tierKeys.indexOf(b));
  const paidPlans = [...new Set(moneyRows.map((r) => planName(r.planKey)))].sort(byPlan);
  const tierFils = sumBy(moneyRows, tierOf, (r) => r.fils);
  const cellFils = sumBy(moneyRows, (r) => `${tierOf(r)}|${planName(r.planKey)}`, (r) => r.fils);

  const salesKey = (r: Sold) => `${sizeName(r)}|${r.days}`;
  const salesFils = sumBy(moneyRows, salesKey, (r) => r.fils);
  const sales = [...sumBy(orderRows, salesKey, (r) => r.n)]
    .map(([key, orders]) => {
      const cut = key.lastIndexOf("|");
      return { size: key.slice(0, cut), days: Number(key.slice(cut + 1)), orders, ...(money ? { revenue: aed(salesFils.get(key) ?? 0) } : {}) };
    })
    .sort((a, b) => b.orders - a.orders || (b.revenue ?? 0) - (a.revenue ?? 0) || a.size.localeCompare(b.size) || a.days - b.days);

  const lengthFils = sumBy(moneyRows, (r) => String(r.days), (r) => r.fils);
  const lengths = [...sumBy(orderRows, (r) => String(r.days), (r) => r.n)]
    .map(([days, orders]) => ({ days: Number(days), orders, ...(money ? { revenue: aed(lengthFils.get(days) ?? 0) } : {}) }))
    .sort((a, b) => a.days - b.days);

  // Ranked by money for a viewer who may see it, else by tiffins; custom sizes are left out.
  const rank = money ? "revenue" : "tiffins";
  const top = sizeSales.filter((r) => !r.custom && r[rank] > 0).sort((a, b) => b[rank] - a[rank])[0];

  return {
    tiffins,
    picks: dishes.reduce((s, r) => s + r.n, 0),
    pickers: pickers!.n,
    customers: customers!.n,
    netPerTiffin: money ? (tiffins > 0 ? aed(net / tiffins) : null) : undefined,
    topSize: top?.size ?? null,
    trees,
    diet,
    tiers: money ? paidTiers.map((key) => ({ key, tier: tierName(key), paid: aed(tierFils.get(key)!) })) : null,
    tierByPlan: money
      ? { rows: paidTiers.map(tierName), columns: paidPlans, cells: paidTiers.map((t) => paidPlans.map((p) => (cellFils.has(`${t}|${p}`) ? aed(cellFils.get(`${t}|${p}`)!) : null))) }
      : null,
    /** Portion size keys in the kitchen's order, so each keeps one colour. */
    tierKeys,
    sales,
    lengths,
    dishes,
  };
}
