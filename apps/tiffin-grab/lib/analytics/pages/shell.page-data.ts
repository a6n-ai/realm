import { TAB_PERMS } from "@/app/(dashboard)/dashboard/analytics/tab-perms";
import { NoFranchiseAccessError, resolveAnalyticsScope, type ScopeSearchParams } from "@/lib/analytics/metrics/scope";
import { REVENUE_METHODS } from "@/lib/analytics/revenue.service";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import { getAnalyticsFilterOptions } from "@/lib/analytics/shared-filters";
import type { AnalyticsFilterOptions } from "@/lib/analytics/shared-filter-params";
import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { paymentMethodLabel } from "@/lib/payments/method-label";
import { STATUS_OPTIONS } from "@/lib/support/complaint-filters";
import { PRIORITY_OPTIONS } from "@/lib/support/ticket-priority";
import { categoryLabel, SUBCATEGORIES, TICKET_CATEGORIES } from "@/lib/support/ticket-taxonomy";
import { type Visible, noVisibleOrgs } from "@/lib/tenant/org-scope";

// The analytics shell's data, shared by both apps. The analytics:read guard stays in each app.
/** A `FacetDef` whose options are plain text: the shape that can cross to the browser. */
type WireOption = { value: string; label: string; parent?: string };
type FacetDef = { kind: "select"; field: string; label: string; options: WireOption[] } | { kind: "multi"; field: string; label: string; options: WireOption[]; dependsOn?: string };

const REVENUE_FACETS: FacetDef[] = [
  {
    kind: "multi",
    field: "method",
    label: "Payment method",
    options: REVENUE_METHODS.map((m) => ({ value: m, label: paymentMethodLabel(m) })),
  },
];


/** Only categories and sub-categories that have tickets in the viewer's franchises. */
function complaintFacets(tickets: AnalyticsFilterOptions["tickets"]): FacetDef[] {
  const cats = new Set(tickets.map((t) => t.category));
  const pairs = new Set(tickets.flatMap((t) => (t.subcategory ? [`${t.category}/${t.subcategory}`] : [])));
  return [
    {
      kind: "select",
      field: "category",
      label: "Category",
      options: TICKET_CATEGORIES.filter((c) => cats.has(c)).map((c) => ({ value: c, label: categoryLabel(c) })),
    },
    {
      kind: "multi",
      field: "subcategory",
      label: "Sub-category",
      dependsOn: "category",
      options: TICKET_CATEGORIES.flatMap((c) =>
        SUBCATEGORIES[c].filter((s) => pairs.has(`${c}/${s.value}`)).map((s) => ({ value: s.value, label: s.label, parent: c })),
      ),
    },
    { kind: "multi", field: "status", label: "Status", options: STATUS_OPTIONS.map((s) => ({ ...s })) },
    { kind: "multi", field: "priority", label: "Priority", options: PRIORITY_OPTIONS.map((p) => ({ ...p })) },
  ];
}

/** The viewer's scope, or the way back when the `org` URL value is not one they can see. */
export async function analyticsScopeData(path: string, sp: ScopeSearchParams): Promise<{ scope: AnalyticsScope } | { unavailable: { href: string } }> {
  try {
    return { scope: await resolveAnalyticsScope(sp, await getSession()) };
  } catch (e) {
    if (!(e instanceof NoFranchiseAccessError) || e.reason !== "org_not_visible") throw e;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (k !== "org" && v) qs.set(k, v);
    const s = qs.toString();
    return { unavailable: { href: s ? `${path}?${s}` : path } };
  }
}

export async function analyticsAccess() {
  const visible = await resolveSessionVisibleOrgIds(await getSession());
  const [tabs, finance, ticket] = await Promise.all([
    Promise.all(TAB_PERMS.map(async ([href, perms]) => ((await can(perms)) ? href : null))),
    can({ finance: ["read"] }),
    can({ ticket: ["read"] }),
  ]);
  return { visible, noAccess: noVisibleOrgs(visible), allowedTabs: tabs.filter((h): h is string => h !== null), finance, ticket };
}

export async function analyticsFilterData(visible: Visible, allowed: { finance: boolean; ticket: boolean }) {
  const options = await getAnalyticsFilterOptions(visible, { tickets: allowed.ticket });
  return { options, revenueFacets: allowed.finance ? REVENUE_FACETS : [], complaintFacets: allowed.ticket ? complaintFacets(options.tickets) : [] };
}

export async function analyticsShellData() {
  const { visible, noAccess, allowedTabs, finance, ticket } = await analyticsAccess();
  if (noAccess) return { noAccess: true as const };
  return { noAccess: false as const, allowedTabs, filters: await analyticsFilterData(visible, { finance, ticket }) };
}

/** What a tab may read: nothing for a viewer with no franchise or without the tab's permissions. */
export async function analyticsTabScope(path: string, sp: ScopeSearchParams) {
  if (noVisibleOrgs(await resolveSessionVisibleOrgIds(await getSession()))) return { state: "denied" as const };
  const resolved = await analyticsScopeData(path, sp);
  if ("unavailable" in resolved) return { state: "unavailable" as const, href: resolved.unavailable.href };
  if (!(await can(TAB_PERMS.find(([href]) => href === path)![1]))) return { state: "denied" as const };
  return { state: "ready" as const, scope: resolved.scope };
}
