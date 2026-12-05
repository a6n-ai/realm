import { slotTone, TONE_COLOR } from "@/components/dashboard/analytics/chart-math";
import { inquiriesHref } from "@/lib/analytics/drill";
import { getEmployeeRollup } from "@/lib/analytics/employees.service";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { ratePct } from "@/lib/money";
import { getMoneyFormatter } from "@/lib/settings";
import { once } from "./once";
import type { StatWire } from "./stat-wire";

// The employees tab's sections, shared by both apps. The caller has already passed finance:read.
// A rep's user id is internal: it picks colours here and is never returned.
export function employeesSources(scope: AnalyticsScope) {
  return { scope, rollup: once(() => getEmployeeRollup(scope)) };
}
type Sources = ReturnType<typeof employeesSources>;

// A rep keeps one colour in every donut on the page: their rank by revenue owned (the rollup's order).
const repTone = (rows: { userId: string }[], r: { userId: string }) => slotTone(r.userId, rows.map((x) => x.userId));

export async function employeesStats({ scope, rollup }: Sources): Promise<StatWire[]> {
  const usd = await getMoneyFormatter({ whole: true });
  const { rows, unassignedRevenue } = await rollup();
  const worked = rows.reduce((s, r) => s + r.leadsWorked, 0);
  const converted = rows.reduce((s, r) => s + r.leadsConverted, 0);
  const resolved = rows.reduce((s, r) => s + r.ticketsResolved, 0);
  const hours = rows.reduce((s, r) => s + (r.avgResolutionHours ?? 0) * r.ticketsResolved, 0);
  return [
    { label: "Active reps", value: rows.length, hint: "Reps with any orders, leads, tickets or actions in range", badge: "Reps", badgeTone: "neutral" },
    {
      label: "Revenue owned",
      value: usd(rows.reduce((s, r) => s + r.revenueOwned, 0)),
      hint: `${usd(unassignedRevenue)} unassigned · net, ${DATE_BASIS_LABEL.money}`,
      badge: "Revenue",
      badgeTone: "ok",
    },
    {
      label: "Lead conversion",
      value: worked > 0 ? `${ratePct(converted, worked)}%` : "—",
      hint: `${converted} converted of ${worked} worked · ${DATE_BASIS_LABEL.leads}`,
      href: inquiriesHref(scope),
      badge: "Leads",
      badgeTone: "brand",
    },
    {
      label: "Avg resolution",
      value: resolved > 0 ? `${Math.round((hours / resolved) * 10) / 10}h` : "—",
      hint: `${resolved} tickets resolved or closed in range`,
      href: "/dashboard/tickets?status=resolved,closed",
      badge: "Tickets",
      badgeTone: "neutral",
    },
  ];
}

export async function employeesCards({ rollup }: Sources) {
  const usd = await getMoneyFormatter({ whole: true });
  const { rows } = await rollup();
  return rows.slice(0, 12).map((r) => ({
    name: r.name,
    revenue: usd(r.revenueOwned),
    ordersOwned: r.ordersOwned,
    renewalRatePct: r.renewalRatePct,
    leadsWorked: r.leadsWorked,
    leadsConverted: r.leadsConverted,
    ticketsResolved: r.ticketsResolved,
    avgResolutionHours: r.avgResolutionHours,
    actions: r.actions,
  }));
}

export async function employeesRevenue({ rollup }: Sources) {
  const { rows, unassignedRevenue } = await rollup();
  const boxes = [
    ...rows.filter((r) => r.revenueOwned > 0).map((r) => ({ name: r.name, value: r.revenueOwned, tone: repTone(rows, r) })),
    ...(unassignedRevenue > 0 ? [{ name: "Unassigned", value: unassignedRevenue, tone: "muted" as const }] : []),
  ];
  return boxes.map((b) => ({ name: b.name, children: [{ name: b.name, value: b.value, color: TONE_COLOR[b.tone as keyof typeof TONE_COLOR] }] }));
}

export async function employeesWorkload({ rollup }: Sources) {
  const { rows } = await rollup();
  return rows.filter((r) => r.actions > 0).map((r) => ({ label: r.name, value: r.actions, tone: repTone(rows, r) }));
}

export async function employeesLeads({ rollup }: Sources) {
  const { rows } = await rollup();
  return rows.map((r) => ({ label: r.name, value: r.leadsWorked, tone: repTone(rows, r) }));
}

export async function employeesTickets({ rollup }: Sources) {
  const { rows } = await rollup();
  return rows.map((r) => ({ label: r.name, value: r.ticketsResolved, tone: repTone(rows, r) }));
}

export async function employeesTable({ scope, rollup }: Sources) {
  const { rows } = await rollup();
  return rows.map(({ userId: _internal, publicId, ...r }, i) => ({
    ...r,
    key: String(i),
    leadsHref: publicId ? inquiriesHref(scope, { owner: publicId }) : null,
    convertedHref: publicId ? inquiriesHref(scope, { owner: publicId, stage: "converted" }) : null,
    ticketsHref: `/dashboard/tickets?status=resolved,closed&owner=${encodeURIComponent(r.name)}`,
  }));
}
