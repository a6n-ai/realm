import type { Tone } from "@/components/dashboard/analytics/chart-math";
import { calendarDays } from "@/lib/analytics/calendar-days";
import { calendarSkeletonHeight } from "@/lib/analytics/calendar-height";
import {
  getByCategory,
  getByPlan,
  getByZone,
  getComplaintDaily,
  getComplaintKpis,
  getNeedsAttention,
  getPriorityMix,
  getRepeatCustomers,
  getStatusMix,
  getTopIssues,
} from "@/lib/analytics/complaints.service";
import { DATE_BASIS_LABEL, type AnalyticsScope } from "@/lib/analytics/scope-types";
import { formatEpoch } from "@/lib/format/datetime";
import { complaintHref, NOT_LINKED, scopeToComplaintFilters, type ComplaintFilters } from "@/lib/support/complaint-filters";
import { OPEN_STATUSES } from "@/lib/support/ticket-status";
import type { StatWire } from "./stat-wire";

// The complaints tab's sections, shared by both apps. The caller has already passed ticket:read.
const TICKET_TONE: Record<string, Tone> = { open: "warning", in_progress: "c2", waiting_on_customer: "c3", resolved: "success", closed: "muted" };

/** Drill-through link: carries the page's active filters plus the clicked slice. */
const ticketsHref = (scope: AnalyticsScope, extra: Partial<ComplaintFilters> = {}) => complaintHref("/dashboard/tickets", { ...scopeToComplaintFilters(scope), ...extra });

export const complaintsLayout = (scope: AnalyticsScope) => ({ calendarHeight: calendarSkeletonHeight(scope) });

export async function complaintsKpis(scope: AnalyticsScope): Promise<StatWire[]> {
  const [k, priorities] = await Promise.all([getComplaintKpis(scope), getPriorityMix(scope)]);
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

export async function complaintsAttention(scope: AnalyticsScope) {
  const a = await getNeedsAttention(scope);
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

export async function complaintsCalendar(scope: AnalyticsScope) {
  const rows = await getComplaintDaily(scope);
  return { ...calendarDays(scope), days: rows.map((r) => ({ date: r.iso, value: r.n })) };
}

export async function complaintsCategories(scope: AnalyticsScope) {
  const rows = await getByCategory(scope);
  // Feedback and suggestions are shown but not counted as complaints.
  return rows.map((r) => ({ category: r.category, n: r.n, href: ticketsHref(scope, { categories: [r.value] }), muted: r.isComplaint ? 0 : 1 }));
}

/** Every sub-category ranked together, so no category has to be picked first. */
export async function complaintsSubcategories(scope: AnalyticsScope) {
  const rows = await getTopIssues(scope, 100);
  return rows.map((r) => ({
    label: r.subcategory ? `${r.label} · ${r.categoryLabel}` : `${r.categoryLabel} · no sub-category`,
    n: r.n,
    href: ticketsHref(scope, { categories: [r.category], subcategories: r.subcategory ? [r.subcategory] : [] }),
  }));
}

export async function complaintsStatuses(scope: AnalyticsScope) {
  const rows = await getStatusMix(scope);
  return rows.map((r) => ({ label: r.status, value: r.n, tone: TICKET_TONE[r.value] ?? ("chart" as const), href: ticketsHref(scope, { statuses: [r.value] }) }));
}

export async function complaintsRepeats(scope: AnalyticsScope) {
  const rows = await getRepeatCustomers(scope, 10);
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

export async function complaintsPlans(scope: AnalyticsScope) {
  const rows = await getByPlan(scope);
  return rows.map((r) => ({ label: r.label, value: r.n, tone: r.value === NOT_LINKED ? ("muted" as const) : ("chart" as const), href: ticketsHref(scope, { plans: [r.value] }) }));
}

export async function complaintsZones(scope: AnalyticsScope) {
  const rows = await getByZone(scope);
  return rows.map((r) => ({ label: r.label, n: r.n, href: ticketsHref(scope, { zones: [r.value] }), muted: r.value === NOT_LINKED ? 1 : 0 }));
}
