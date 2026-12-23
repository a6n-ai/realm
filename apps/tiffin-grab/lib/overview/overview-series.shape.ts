import { addDaysIso } from "@foundry/commons/util/dates";
import { ratePct } from "@/lib/money";

export type OverviewDay = { date: string; revenue: number; orders: number; tiffins: number };
export type OverviewSeries = {
  /** Oldest first, 14 days ending today. */
  days: OverviewDay[];
  mtdRevenue: number;
  activePlans: number;
  renewal: { rate: number | null; prevRate: number | null; renewed: number; ended: number };
};

type Renewals = { ended: number; renewed: number };

const rate = (r: Renewals) => (r.ended > 0 ? ratePct(r.renewed, r.ended) : null);

/** The Overview's 14-day series from the daily scorecard, scheduled tiffins per day and the two 30-day renewal windows. */
export function shapeOverviewSeries(i: {
  today: string;
  scorecard: { date: string; revenue: number; orders: number }[] | null;
  deliveryDays: { iso: string; scheduled: number }[];
  activePlans: number;
  renewals: Renewals;
  prevRenewals: Renewals;
}): OverviewSeries {
  const rows = i.scorecard ?? [];
  const monthStart = `${i.today.slice(0, 8)}01`;
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const sched = new Map(i.deliveryDays.map((d) => [d.iso, d.scheduled]));
  const days = Array.from({ length: 14 }, (_, n) => {
    const date = addDaysIso(i.today, n - 13);
    const r = byDate.get(date);
    return { date, revenue: r?.revenue ?? 0, orders: r?.orders ?? 0, tiffins: sched.get(date) ?? 0 };
  });
  return {
    days,
    mtdRevenue: rows.filter((r) => r.date >= monthStart).reduce((s, r) => s + r.revenue, 0),
    activePlans: i.activePlans,
    renewal: { rate: rate(i.renewals), prevRate: rate(i.prevRenewals), ...i.renewals },
  };
}
