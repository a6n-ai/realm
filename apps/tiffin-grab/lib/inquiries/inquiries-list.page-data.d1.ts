import type { Country as CountryCode } from "react-phone-number-input";
import { zonedDateIso } from "@foundry/commons";
import { eq as facetEq } from "@foundry/commons/model/condition";
import type { FacetDef } from "@/components/ds";
import { dayRange } from "@foundry/commons/util/dates";
import { parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { parseSort } from "@foundry/design-system/list-sort";
import { and, asc, eq, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { categoryRules } from "@/lib/catalog/category-rules";
import { loadCatalogSnapshotD1, type CatalogSettings } from "@/lib/catalog/load.d1";
import { listableMealSizes } from "@/lib/catalog/types";
import { RECOMMENDATION_LIMIT } from "@/lib/dashboard/recommendation-limit";
import { currentMonthEpochRange } from "@/lib/dates/epoch-window";
import { dateQs, parseRangeParams, rangeParams, type WithUrlDates } from "@/lib/dates/range-params";
import {
  groupCounts,
  inquiryBucketWhere,
  listForPipeline,
  queueCounts,
  recommendedLeads,
  type QueueTab,
} from "@/lib/inquiries/inquiries.service.d1";
import { inquirySpec } from "@/lib/inquiries/inquiry-facets";
import { leadScope } from "@/lib/inquiries/lead-scope";
import { listActiveLeadSources, loadSourceOptionsD1 } from "@/lib/inquiries/lead-sources.service.d1";
import { parseInquiryBucket } from "@/lib/list/inquiries-drill";
import { ALL_OWNERS, ME, resolveOwnerParam } from "@/lib/list/presets";
import {
  RENEWAL_QUEUES,
  hideUnpaidStatus,
  parseRenewalsFilter,
  renewalQueueFilter,
  resolveRange,
  type RenewalsFilter,
} from "@/lib/renewals/filters";
import { recommendedRenewals } from "@/lib/renewals/next-renewal.service.d1";
import { countTrackQueues, listRenewals, type RenewalRow } from "@/lib/renewals/renewals.service.d1";
import { listAssignableStaff } from "@/lib/staff/assignable-staff.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

export type InquiriesListActor = {
  viewerId: string | null;
  visible: Visible;
  ownClient?: string | null;
  canRenewals: boolean;
  canExport: boolean;
  canReassign: boolean;
  wallet: boolean;
  finance: boolean;
};

export type InquiriesListSettings = Omit<CatalogSettings, "timezone"> & { timezone: string; defaultCountry: CountryCode };

type Search = Record<string, string | undefined>;
const QUEUES: QueueTab[] = ["due", "overdue", "upcoming", "open", "closed", "quick"];
const EVERYONE = [
  { value: ME, label: "Me" },
  { value: ALL_OWNERS, label: "All owners" },
];

const plain = (options: { value: string; label: unknown; parent?: string }[]) =>
  options.map((o) => ({ value: o.value, label: String(o.label), ...(o.parent ? { parent: o.parent } : {}) }));

function fillDefaultMonthD1<T extends { from?: string; to?: string; range?: string }>(sp: T, timezone: string, now: number): T {
  const parsed = parseRangeParams(sp, timezone, now);
  if (parsed.from == null && parsed.to == null) {
    const month = currentMonthEpochRange(timezone, now);
    return { ...sp, from: String(month.from), to: String(month.to), dateQs: "" } satisfies WithUrlDates as T;
  }
  const dates = parsed.preset ? rangeParams({ preset: parsed.preset }, timezone, now) : rangeParams(parsed, timezone, now, { exact: true });
  return {
    ...sp,
    from: parsed.from == null ? undefined : String(parsed.from),
    to: parsed.to == null ? undefined : String(parsed.to),
    dateQs: dateQs(dates),
  } satisfies WithUrlDates as T;
}

function withListDatesD1<T extends { from?: string; to?: string; range?: string; q?: string }>(sp: T, timezone: string, now: number): T {
  if (sp.q?.trim()) return { ...sp, from: undefined, to: undefined, dateQs: undefined } satisfies WithUrlDates as T;
  return fillDefaultMonthD1(sp, timezone, now);
}

function epochBoundsWhereD1(sp: { from?: string; to?: string }): SQL | undefined {
  const n = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const a = n(sp.from);
  const b = n(sp.to);
  if (a != null && b != null) return and(gte(s.inquiries.createdAt, Math.min(a, b)), lte(s.inquiries.createdAt, Math.max(a, b)));
  if (a != null) return gte(s.inquiries.createdAt, a);
  if (b != null) return lte(s.inquiries.createdAt, b);
  return undefined;
}

function clockD1(timezone: string, now: number) {
  const today = zonedDateIso(now, timezone);
  const { start: dayStart, end: dayEnd } = dayRange(today, timezone);
  return { timezone, now, today, dayStart, dayEnd };
}

function visibleZonesWhere(visible: Visible): SQL | undefined {
  if (visible === "all") return eq(s.deliveryZones.active, true);
  if (noVisibleOrgs(visible)) return sql`1 = 0`;
  return and(eq(s.deliveryZones.active, true), or(isNull(s.deliveryZones.organizationId), inArray(s.deliveryZones.organizationId, visible)));
}

function ownerHref(search: Search, key: "leadOwner" | "renewalOwner", owner: string): string {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) {
    if (typeof v === "string" && k !== key && !(key === "leadOwner" && k === "page")) next.set(k, v);
  }
  next.set(key, owner);
  return `/dashboard/inquiries?${next.toString()}`;
}

function hideRenewalMoneyD1<T extends RenewalRow>(rows: T[], { wallet, finance }: { wallet: boolean; finance: boolean }) {
  return hideUnpaidStatus(rows, finance).map((r) => ({
    ...r,
    walletCoins: wallet ? (r.walletCoins ?? null) : null,
    totalSpent: finance ? (r.totalSpent ?? null) : null,
  }));
}

async function loadOwnerOptionsD1(db: Db, actor: Pick<InquiriesListActor, "visible" | "ownClient">) {
  const staff = await listAssignableStaff(db, actor.visible, actor.ownClient ?? null);
  return staff.map((st) => ({ value: st.publicId, label: st.name }));
}

export function inquiriesFrame(search: Search, canRenewals: boolean) {
  return { canRenewals, view: canRenewals && search.view === "renewals" ? ("renewals" as const) : ("leads" as const) };
}

export async function inquiryStats(
  db: Db,
  visible: Visible,
  viewerId: string | null,
  search: Search,
  timezone: string,
  now = Date.now(),
) {
  const sp = fillDefaultMonthD1(search, timezone, now);
  const where = epochBoundsWhereD1(sp);
  const owner = resolveOwnerParam(sp.owner, viewerId ?? undefined);
  const g = await groupCounts(db, visible, where, owner ? facetEq("owner", owner) : undefined);
  const total = g.lead + g.followUp + g.took + g.lost;
  const pct = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : "—");
  const href = (bucket: "all" | "lead" | "follow_up" | "took" | "lost") => inquiriesListHrefSafe(sp, bucket);
  return [
    { key: "total" as const, label: "Total", value: total, hint: "created in selected dates", href: href("all") },
    { key: "lead" as const, label: "Lead", value: g.lead, hint: "new · no response", href: href("lead") },
    { key: "follow_up" as const, label: "Follow-up", value: g.followUp, hint: "responded · future · expected", href: href("follow_up") },
    { key: "took" as const, label: "Took plan/trial", value: g.took, hint: `${pct(g.took)} conversion`, href: href("took") },
    { key: "lost" as const, label: "Lost", value: g.lost, hint: `${pct(g.lost)} · lost or undeliverable`, href: href("lost") },
  ];
}

function inquiriesListHrefSafe(sp: { from?: string; to?: string; owner?: string } & WithUrlDates, bucket: "all" | "lead" | "follow_up" | "took" | "lost") {
  const qs = new URLSearchParams();
  if (sp.dateQs != null && sp.dateQs !== "") {
    for (const [k, v] of new URLSearchParams(sp.dateQs)) qs.set(k, v);
  } else {
    if (sp.from) qs.set("from", sp.from);
    if (sp.to) qs.set("to", sp.to);
  }
  if (sp.owner) qs.set("owner", sp.owner);
  qs.set("bucket", bucket);
  return `/dashboard/inquiries?${qs.toString()}`;
}

async function sheetDataD1(db: Db, visible: Visible, settings: InquiriesListSettings) {
  const [sources, zones, catalog] = await Promise.all([
    listActiveLeadSources(db),
    db
      .select({ name: s.deliveryZones.name, postalPrefixes: s.deliveryZones.postalPrefixes, slotWindow: s.deliveryZones.slotWindow, active: s.deliveryZones.active })
      .from(s.deliveryZones)
      .where(visibleZonesWhere(visible))
      .orderBy(asc(s.deliveryZones.name)),
    loadCatalogSnapshotD1(db, settings),
  ]);
  return {
    defaultCountry: settings.defaultCountry,
    timeZone: settings.timezone,
    sources,
    zones,
    catalog: {
      plans: catalog.plans.map((p) => ({ key: p.key, name: p.name, foodCategory: p.foodCategory })),
      mealSizes: listableMealSizes(catalog.mealSizes).map((m) => ({ id: m.publicId, name: m.name, diet: m.planKey })),
      frequencies: catalog.frequencies.map((f) => ({ key: f.key, name: f.name, weekdays: f.weekdays })),
      foodCategories: catalog.foodCategories?.map((c) => categoryRules(catalog, c.key)),
    },
  };
}

export async function newInquiryData(db: Db, visible: Visible, settings: InquiriesListSettings, canExport: boolean) {
  return { sheet: await sheetDataD1(db, visible, settings), canExport };
}

/** The Leads view's recommended leads for the card's owner (default: the signed-in user). Ignores the list's other filters. */
export async function nextLeadsData(
  db: Db,
  actor: InquiriesListActor,
  search: Search,
  settings: InquiriesListSettings,
  now = Date.now(),
) {
  const { view } = inquiriesFrame(search, actor.canRenewals);
  if (!actor.viewerId || view === "renewals") return null;
  const { timezone, dayStart, dayEnd } = clockD1(settings.timezone, now);
  const leadOwner = search.leadOwner ?? ME;
  const scope = leadScope(leadOwner, actor.viewerId);
  const owner = (options: { value: string; label: string }[]) => ({
    current: leadOwner,
    options: options.map((o) => ({ ...o, href: ownerHref(search, "leadOwner", o.value) })),
  });
  const base = {
    viewAllHref: `/dashboard/inquiries?queue=open&owner=${encodeURIComponent(leadOwner)}`,
    upcomingHref: `/dashboard/inquiries?queue=upcoming&owner=${encodeURIComponent(leadOwner)}`,
    timeZone: timezone,
    now,
    dayStart,
    dayEnd,
  };
  try {
    const [owners, { publicIds, total }] = await Promise.all([
      loadOwnerOptionsD1(db, actor),
      recommendedLeads(db, actor.visible, scope, dayStart, dayEnd, RECOMMENDATION_LIMIT),
    ]);
    const rows = publicIds.length
      ? (await listForPipeline(db, actor.visible, scope, { page: 0, size: publicIds.length }, undefined, undefined, inArray(s.inquiries.id, publicIds), now)).items
      : [];
    return {
      ...base,
      leads: publicIds.flatMap((id) => rows.filter((r) => r.publicId === id)),
      toAct: total,
      owner: owner([...EVERYONE, ...plain(owners)]),
      error: undefined,
    };
  } catch (error) {
    console.error("Next leads failed to load", error);
    return { ...base, leads: [], toAct: 0, owner: owner(EVERYONE), error: "Something went wrong loading your leads. Try again." };
  }
}

/** The Renewals view's recommended plans for the card's owner (default: the signed-in user). Ignores the list's other filters. */
export async function nextRenewalsData(
  db: Db,
  actor: InquiriesListActor,
  search: Search,
  settings: InquiriesListSettings,
  now = Date.now(),
) {
  const { view } = inquiriesFrame(search, actor.canRenewals);
  if (!actor.viewerId || view !== "renewals") return null;
  const [owners, { today, dayStart, dayEnd }] = await Promise.all([
    loadOwnerOptionsD1(db, actor),
    Promise.resolve(clockD1(settings.timezone, now)),
  ]);
  const renewalOwner = search.renewalOwner ?? ME;
  const scope = { visible: actor.visible, owner: resolveOwnerParam(renewalOwner, actor.viewerId) ?? null };
  const owner = (options: { value: string; label: string }[]) => ({
    current: renewalOwner,
    options: options.map((o) => ({ ...o, href: ownerHref(search, "renewalOwner", o.value) })),
  });
  const base = { today, viewAllHref: "/dashboard/inquiries?view=renewals&queue=renew" };
  try {
    const { rows, total } = await recommendedRenewals(db, scope, today, { dayStart, dayEnd }, RECOMMENDATION_LIMIT, {
      wallet: actor.wallet,
      finance: actor.finance,
    });
    return {
      ...base,
      rows: hideRenewalMoneyD1(rows, { wallet: actor.wallet, finance: actor.finance }),
      toAct: total,
      owner: owner([...EVERYONE, ...plain(owners)]),
      error: undefined,
    };
  } catch (error) {
    console.error("Next renewals failed to load", error);
    return { ...base, rows: [], toAct: 0, owner: owner(EVERYONE), error: "Something went wrong loading your renewals. Try again." };
  }
}

export async function leadQueueData(
  db: Db,
  actor: InquiriesListActor,
  search: Search,
  settings: InquiriesListSettings,
  now = Date.now(),
) {
  if (inquiriesFrame(search, actor.canRenewals).view === "renewals") return null;
  const [owners, { sources, subsources }, sheet, zoneRows] = await Promise.all([
    loadOwnerOptionsD1(db, actor),
    loadSourceOptionsD1(db),
    sheetDataD1(db, actor.visible, settings),
    db
      .selectDistinct({ value: s.deliveryZones.name, label: s.deliveryZones.name })
      .from(s.deliveryZones)
      .where(visibleZonesWhere(actor.visible))
      .orderBy(asc(s.deliveryZones.name)),
  ]);
  const { dayStart, dayEnd } = clockD1(settings.timezone, now);
  const options = { owners: plain(owners), sources: plain(sources), subsources: plain(subsources), zones: plain(zoneRows) };
  const sp = withListDatesD1(search, settings.timezone, now);
  const bucket = parseInquiryBucket(sp.bucket);
  const queue = QUEUES.find((q) => q === sp.queue) ?? "due";
  const bucketWhere = bucket ? inquiryBucketWhere(bucket) : undefined;
  const { condition, page } = parseFilterState(inquirySpec(options), { ...sp, owner: resolveOwnerParam(sp.owner, actor.viewerId ?? undefined) });
  const sort = parseSort(sp, ["name", "owner", "stage", "source", "nextFollowUp", "created"], {
    column: "created",
    dir: queue === "quick" ? "asc" : "desc",
  });
  const [result, counts, staff] = await Promise.all([
    listForPipeline(db, actor.visible, condition, page, sort, bucket ? undefined : { tab: queue, dayStart, dayEnd }, bucketWhere, now),
    queueCounts(db, actor.visible, condition, dayStart, dayEnd),
    actor.canReassign ? listAssignableStaff(db, actor.visible, actor.ownClient ?? null) : Promise.resolve([]),
  ]);
  return {
    queue,
    counts,
    options,
    sheet,
    rows: result.items,
    total: result.total,
    page: page.page,
    size: page.size,
    sort,
    canReassign: actor.canReassign,
    staff,
    dayStart,
  };
}

/** The Renewals queue: plans, not leads. Null without order:read or on the Leads view. Dates follow the top range. */
export async function renewalQueueData(
  db: Db,
  actor: InquiriesListActor,
  search: Search,
  settings: InquiriesListSettings,
  now = Date.now(),
) {
  if (inquiriesFrame(search, actor.canRenewals).view !== "renewals") return null;
  const [owners, { timezone, today, dayStart, dayEnd }] = await Promise.all([
    loadOwnerOptionsD1(db, actor),
    Promise.resolve(clockD1(settings.timezone, now)),
  ]);
  const day = { dayStart, dayEnd };
  const queue = RENEWAL_QUEUES.find((q) => q === search.queue) ?? "renew";
  const f: RenewalsFilter = {
    ...parseRenewalsFilter(withListDatesD1(search, settings.timezone, now)),
    tab: "renewals",
    type: null,
    dateBy: "last",
    ending: null,
    ended: null,
    status: null,
    renewed: null,
    owner: resolveOwnerParam(search.owner, actor.viewerId ?? undefined) ?? null,
    ...renewalQueueFilter(queue),
  };
  const facet: FacetDef = { kind: "search", fields: ["fullName", "deploymentId", "phone"] };
  const { page } = parseFilterState([facet], search);
  const range = resolveRange(f, timezone);
  const [result, counts] = await Promise.all([
    listRenewals(db, actor.visible, f, today, { page: page.page, size: page.size }, range, day, {
      wallet: actor.wallet,
      finance: actor.finance,
    }),
    countTrackQueues(db, actor.visible, f, today, range, day),
  ]);
  return {
    queue,
    counts,
    owners: plain(owners),
    rows: hideRenewalMoneyD1(result.items, { wallet: actor.wallet, finance: actor.finance }),
    total: result.total,
    page: page.page,
    size: page.size,
    today,
  };
}

export async function inquiriesPageData(
  db: Db,
  actor: InquiriesListActor,
  search: Search,
  settings: InquiriesListSettings,
  now = Date.now(),
) {
  const [frame, stats, add, nextLeads, nextRenewals, leads, renewals] = await Promise.all([
    Promise.resolve(inquiriesFrame(search, actor.canRenewals)),
    inquiryStats(db, actor.visible, actor.viewerId, search, settings.timezone, now),
    newInquiryData(db, actor.visible, settings, actor.canExport),
    nextLeadsData(db, actor, search, settings, now),
    nextRenewalsData(db, actor, search, settings, now),
    leadQueueData(db, actor, search, settings, now),
    renewalQueueData(db, actor, search, settings, now),
  ]);
  return { ...frame, stats, add, nextLeads, nextRenewals, leads, renewals };
}

export async function inquiryImportSources(db: Db) {
  return (await loadSourceOptionsD1(db)).sources.map((src) => ({ key: src.value, label: String(src.label) }));
}
