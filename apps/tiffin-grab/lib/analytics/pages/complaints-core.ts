import type { Bound } from "@/lib/runtime/bound";
import type { Tone } from "@/components/dashboard/analytics/chart-math";
import { calendarDays } from "@/lib/analytics/calendar-days";
import { calendarSkeletonHeight } from "@/lib/analytics/calendar-height";
import type { getByCategory, getByPlan, getByZone, getComplaintDaily, getComplaintKpis, getNeedsAttention, getPriorityMix, getRepeatCustomers, getStatusMix, getTopIssues } from "@/lib/analytics/complaints.service.d1";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { formatEpoch } from "@/lib/format/datetime";
import { complaintHref, NOT_LINKED, scopeToComplaintFilters, type ComplaintFilters } from "@/lib/support/complaint-filters.pure";
import { OPEN_STATUSES } from "@/lib/support/ticket-status";
import type { StatWire } from "./stat-wire";

/** What this page reads, so one body of logic serves both the Postgres and the D1 store. */
export type Deps = {
  getByCategory: Bound<typeof getByCategory>;
  getByPlan: Bound<typeof getByPlan>;
  getByZone: Bound<typeof getByZone>;
  getComplaintDaily: Bound<typeof getComplaintDaily>;
  getComplaintKpis: Bound<typeof getComplaintKpis>;
  getNeedsAttention: Bound<typeof getNeedsAttention>;
  getPriorityMix: Bound<typeof getPriorityMix>;
  getRepeatCustomers: Bound<typeof getRepeatCustomers>;
  getStatusMix: Bound<typeof getStatusMix>;
  getTopIssues: Bound<typeof getTopIssues>;
};


// The caller has already passed ticket:read.
const TICKET_TONE: Record<string, Tone> = { open: "warning", in_progress: "c2", waiting_on_customer: "c3", resolved: "success", closed: "muted" };

const ticketsHref = (scope: AnalyticsScope, extra: Partial<ComplaintFilters> = {}) => complaintHref("/dashboard/tickets", { ...scopeToComplaintFilters(scope), ...extra });

const complaintsLayout = (d: Deps, scope: AnalyticsScope) => ({ calendarHeight: calendarSkeletonHeight(scope) });

async function complaintsKpis(d: Deps, scope: AnalyticsScope): Promise<StatWire[]> {
  const [k, priorities] = await Promise.all([d.getComplaintKpis(scope), d.getPriorityMix(scope)]);
  const urgent = priorities.find((p) => p.value === "urgent")?.n ?? 0;
  const basis = DATE_BASIS_LABEL.tickets;
  return [
    {
      label: "Total complaints",
      value: k.total,
      hint: `${k.open} open · raised in range, ${basis}${urgent > 0 ? ` · ${urgent} urgent` : ""}`,
      href: ticketsHref(scope),
      badge: "In range",
      badgeTone: "neutral",
      tone: k.open > 0 ? "warn" : undefined,
    },
    {
      label: "Resolution rate",
      value: k.resolutionRatePct != null ? `${k.resolutionRatePct}%` : "—",
      hint: k.resolutionRatePct == null ? `No complaints in range · ${basis}` : `${k.resolved} resolved or closed, of all complaints · ${basis}`,
      href: ticketsHref(scope, { statuses: ["resolved", "closed"] }),
      badge: "Rate",
      badgeTone: "brand",
    },
    {
      label: "Avg. resolution time",
      value: k.avgResolutionHours != null ? `${k.avgResolutionHours}h` : "—",
      hint: k.avgResolutionHours == null ? "Nothing resolved yet" : `From open to resolved · ${basis}`,
      badge: "Time",
      badgeTone: "neutral",
    },
    {
      label: "Per 100 tiffins",
      value: k.perHundredTiffins != null ? k.perHundredTiffins : "—",
      hint: k.perHundredTiffins == null ? "No tiffins delivered in range" : "Complaints against delivered tiffins · by ticket date",
      badge: "Rate",
      badgeTone: "brand",
      footnote: k.perHundredTiffins == null ? undefined : { label: "Tiffins delivered", value: k.deliveredTiffins.toLocaleString() },
    },
  ];
}

async function complaintsAttention(d: Deps, scope: AnalyticsScope) {
  const a = await d.getNeedsAttention(scope);
  if (a.urgent + a.overdue + a.unanswered + a.repeatCustomers === 0) return null;
  return [
    {
      label: "High & critical, still open",
      hint: "Priority high or urgent, not yet resolved",
      n: a.urgent,
      tone: "destructive-light" as const,
      href: ticketsHref(scope, { priorities: ["high", "urgent"], statuses: [...OPEN_STATUSES] }),
    },
    { label: "Overdue", hint: "No reply in 24 hours", n: a.overdue, tone: "warning-light" as const, href: ticketsHref(scope, { statuses: ["open", "in_progress"] }) },
    { label: "Never answered", hint: "No staff reply yet", n: a.unanswered, tone: "warning-light" as const, href: ticketsHref(scope, { statuses: ["new"] }) },
    { label: "Repeat complainers", hint: "Customers complaining more than once", n: a.repeatCustomers, tone: "warning-light" as const, href: "#repeat-customers" },
  ];
}

async function complaintsCalendar(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getComplaintDaily(scope);
  return { ...calendarDays(scope), days: rows.map((r) => ({ date: r.iso, value: r.n })) };
}

async function complaintsCategories(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getByCategory(scope);
  // Feedback and suggestions are shown but not counted as complaints.
  return rows.map((r) => ({ category: r.category, n: r.n, href: ticketsHref(scope, { categories: [r.value] }), muted: r.isComplaint ? 0 : 1 }));
}

async function complaintsSubcategories(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getTopIssues(scope, 100);
  return rows.map((r) => ({
    label: r.subcategory ? `${r.label} · ${r.categoryLabel}` : `${r.categoryLabel} · no sub-category`,
    n: r.n,
    href: ticketsHref(scope, { categories: [r.category], subcategories: r.subcategory ? [r.subcategory] : [] }),
  }));
}

async function complaintsStatuses(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getStatusMix(scope);
  return rows.map((r) => ({ label: r.status, value: r.n, tone: TICKET_TONE[r.value] ?? ("chart" as const), href: ticketsHref(scope, { statuses: [r.value] }) }));
}

async function complaintsRepeats(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getRepeatCustomers(scope, 10);
  const base = ticketsHref(scope);
  return rows.map((r, i) => ({
    rank: i + 1,
    title: r.name ?? r.email ?? "Customer",
    value: String(r.n),
    href: `${base}${base.includes("?") ? "&" : "?"}q=${encodeURIComponent(r.email ?? r.name ?? "")}`,
    meta: [
      ...(r.topCategoryLabel ? [`Mostly ${r.topCategoryLabel}`] : []),
      `Last ${formatEpoch(Number(r.lastAt), { mode: "date", timeZone: scope.tz })}`,
      ...(r.name && r.email ? [r.email] : []),
    ],
  }));
}

async function complaintsPlans(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getByPlan(scope);
  return rows.map((r) => ({ label: r.label, value: r.n, tone: r.value === NOT_LINKED ? ("muted" as const) : ("chart" as const), href: ticketsHref(scope, { plans: [r.value] }) }));
}

async function complaintsZones(d: Deps, scope: AnalyticsScope) {
  const rows = await d.getByZone(scope);
  return rows.map((r) => ({ label: r.label, n: r.n, href: ticketsHref(scope, { zones: [r.value] }), muted: r.value === NOT_LINKED ? 1 : 0 }));
}

/** The page's data over whichever store `deps` read. */
export const complaintsWith = (d: Deps) => {
  const bind = <A extends unknown[], R>(f: (d: Deps, ...a: A) => R) => (...a: A): R => f(d, ...a);
  return {
    complaintsLayout: bind(complaintsLayout),
    complaintsKpis: bind(complaintsKpis),
    complaintsAttention: bind(complaintsAttention),
    complaintsCalendar: bind(complaintsCalendar),
    complaintsCategories: bind(complaintsCategories),
    complaintsSubcategories: bind(complaintsSubcategories),
    complaintsStatuses: bind(complaintsStatuses),
    complaintsRepeats: bind(complaintsRepeats),
    complaintsPlans: bind(complaintsPlans),
    complaintsZones: bind(complaintsZones),
  };
};

export type ComplaintsPage = ReturnType<typeof complaintsWith>;
