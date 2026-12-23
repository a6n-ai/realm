import type { Bound } from "@/lib/runtime/bound";
import { TAB_PERMS } from "@/app/(dashboard)/dashboard/analytics/tab-perms";
import { NoClientAccessError, type ScopeSearchParams } from "@/lib/analytics/metrics/scope.pure";
import type { AnalyticsScope } from "@/lib/analytics/scope-types";
import type { getAnalyticsFilterOptions } from "@/lib/analytics/shared-filters.d1";
import type { AnalyticsFilterOptions } from "@/lib/analytics/shared-filter-params";
import type { can } from "@/lib/auth/guards.d1";
import { paymentMethodLabel, type PaymentMethod } from "@/lib/payments/method-label";
import { STATUS_OPTIONS } from "@/lib/support/complaint-filters.pure";
import { PRIORITY_OPTIONS } from "@/lib/support/ticket-priority";
import { categoryLabel, SUBCATEGORIES, TICKET_CATEGORIES } from "@/lib/support/ticket-taxonomy";
import { type Visible, noVisibleOrgs } from "@/lib/tenant/org-scope.d1";


/** What the Analytics shell reads, so one body of logic serves both the Postgres and the D1 store. */
export type ShellDeps = {
  /** The signed-in viewer's clients. */
  visibleOrgs(): Promise<Visible>;
  /** The viewer's scope for these URL params; throws NoClientAccessError when no client is visible. */
  resolveScope(sp: ScopeSearchParams): Promise<AnalyticsScope>;
  can(perms: Parameters<typeof can>[0]): Promise<boolean>;
  getAnalyticsFilterOptions: Bound<typeof getAnalyticsFilterOptions>;
  revenueMethods: readonly PaymentMethod[];
};

// The analytics:read guard stays with the caller.
type WireOption = { value: string; label: string; parent?: string };
type FacetDef = { kind: "select"; field: string; label: string; options: WireOption[] } | { kind: "multi"; field: string; label: string; options: WireOption[]; dependsOn?: string };

const revenueFacets = (methods: readonly PaymentMethod[]): FacetDef[] => [
  {
    kind: "multi",
    field: "method",
    label: "Payment method",
    options: methods.map((m) => ({ value: m, label: paymentMethodLabel(m) })),
  },
];


/** Only categories and sub-categories that have tickets in the viewer's clients. */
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
async function analyticsScopeData(d: ShellDeps, path: string, sp: ScopeSearchParams): Promise<{ scope: AnalyticsScope } | { unavailable: { href: string } }> {
  try {
    return { scope: await d.resolveScope(sp) };
  } catch (e) {
    if (!(e instanceof NoClientAccessError) || e.reason !== "org_not_visible") throw e;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (k !== "org" && v) qs.set(k, v);
    const s = qs.toString();
    return { unavailable: { href: s ? `${path}?${s}` : path } };
  }
}

async function analyticsAccess(d: ShellDeps) {
  const visible = await d.visibleOrgs();
  const [tabs, finance, ticket] = await Promise.all([
    Promise.all(TAB_PERMS.map(async ([href, perms]) => ((await d.can(perms)) ? href : null))),
    d.can({ finance: ["read"] }),
    d.can({ ticket: ["read"] }),
  ]);
  return { visible, noAccess: noVisibleOrgs(visible), allowedTabs: tabs.filter((h): h is string => h !== null), finance, ticket };
}

async function analyticsFilterData(d: ShellDeps, visible: Visible, allowed: { finance: boolean; ticket: boolean }) {
  const options = await d.getAnalyticsFilterOptions(visible, { tickets: allowed.ticket });
  return { options, revenueFacets: allowed.finance ? revenueFacets(d.revenueMethods) : [], complaintFacets: allowed.ticket ? complaintFacets(options.tickets) : [] };
}

async function analyticsShellData(d: ShellDeps) {
  const { visible, noAccess, allowedTabs, finance, ticket } = await analyticsAccess(d);
  if (noAccess) return { noAccess: true as const };
  return { noAccess: false as const, allowedTabs, filters: await analyticsFilterData(d, visible, { finance, ticket }) };
}

/** What a tab may read: nothing for a viewer with no client or without the tab's permissions. */
async function analyticsTabScope(d: ShellDeps, path: string, sp: ScopeSearchParams) {
  if (noVisibleOrgs(await d.visibleOrgs())) return { state: "denied" as const };
  const resolved = await analyticsScopeData(d, path, sp);
  if ("unavailable" in resolved) return { state: "unavailable" as const, href: resolved.unavailable.href };
  if (!(await d.can(TAB_PERMS.find(([href]) => href === path)![1]))) return { state: "denied" as const };
  return { state: "ready" as const, scope: resolved.scope };
}

/** The shell's data over whichever store `deps` read. */
export const shellWith = (d: ShellDeps) => ({
  analyticsScopeData: (path: string, sp: ScopeSearchParams) => analyticsScopeData(d, path, sp),
  analyticsAccess: () => analyticsAccess(d),
  analyticsFilterData: (visible: Visible, allowed: { finance: boolean; ticket: boolean }) => analyticsFilterData(d, visible, allowed),
  analyticsShellData: () => analyticsShellData(d),
  analyticsTabScope: (path: string, sp: ScopeSearchParams) => analyticsTabScope(d, path, sp),
});
