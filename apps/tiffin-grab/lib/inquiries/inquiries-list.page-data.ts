import { eq, inArray } from "drizzle-orm";
import { zonedDateIso } from "@foundry/commons";
import { eq as facetEq } from "@foundry/commons/model/condition";
import { dayRange } from "@foundry/commons/util/dates";
import { parseSort } from "@foundry/design-system/list-sort";
import { inquiryListQuery } from "@/app/(dashboard)/dashboard/inquiries/list-query";
import { parseFilterState, type FacetDef } from "@/components/ds";
import { db } from "@/db/client";
import { deliveryZones, inquiries } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { categoryRules } from "@/lib/catalog/category-rules";
import { listableMealSizes } from "@/lib/catalog/types";
import { RECOMMENDATION_LIMIT } from "@/lib/dashboard/recommendation-limit";
import { requestNow } from "@/lib/dates/request-now";
import { inquiriesService } from "@/lib/inquiries/inquiries.service";
import { inquirySpec } from "@/lib/inquiries/inquiry-facets";
import { leadScope } from "@/lib/inquiries/lead-scope";
import { listActiveLeadSources } from "@/lib/inquiries/lead-sources.service";
import { epochBoundsWhere, withDefaultMonth, withListDates } from "@/lib/list/default-month";
import { loadOwnerOptions, loadSourceOptions } from "@/lib/list/facet-options";
import { inquiriesListHref } from "@/lib/list/inquiries-drill";
import { ALL_OWNERS, ME, resolveOwnerParam } from "@/lib/list/presets";
import { RENEWAL_QUEUES, parseRenewalsFilter, renewalQueueFilter, resolveRange, type RenewalsFilter } from "@/lib/renewals/filters";
import { recommendedRenewals } from "@/lib/renewals/next-renewal.service";
import { hideRenewalMoney } from "@/lib/renewals/renewals.page-data";
import { countTrackQueues, listRenewals } from "@/lib/renewals/renewals.service";
import { getAppSettings } from "@/lib/settings";
import { listAssignableStaff } from "@/lib/staff/assignable-staff";
import { canReassign } from "@/lib/staff/reassign";

// The Inquiries page's data, shared by both apps. The page guard (inquiry:read) stays in each app;
// everything about renewals is read only with order:read.

type Search = Record<string, string | undefined>;

// Value, label and parent only: the shared option type also allows markup, which cannot cross the wire.
const plain = (options: { value: string; label: unknown; parent?: string }[]) =>
  options.map((o) => ({ value: o.value, label: String(o.label), ...(o.parent ? { parent: o.parent } : {}) }));

async function clock() {
  const { timezone } = await getAppSettings();
  const now = requestNow();
  const today = zonedDateIso(now, timezone);
  const { start: dayStart, end: dayEnd } = dayRange(today, timezone);
  return { timezone, now, today, dayStart, dayEnd };
}

export async function inquiriesFrame(search: Search) {
  const canRenewals = await can({ order: ["read"] });
  return { canRenewals, view: canRenewals && search.view === "renewals" ? ("renewals" as const) : ("leads" as const) };
}

export async function inquiryStats(search: Search) {
  const sp = await withDefaultMonth(search);
  const where = epochBoundsWhere(inquiries.createdAt, sp);
  const owner = resolveOwnerParam(sp.owner, (await getSession())?.user.id);
  const g = await inquiriesService.groupCounts(where, owner ? facetEq("owner", owner) : undefined);
  const total = g.lead + g.followUp + g.took + g.lost;
  const pct = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : "—");
  const href = (bucket: "all" | "lead" | "follow_up" | "took" | "lost") => inquiriesListHref(sp, bucket);
  return [
    { key: "total" as const, label: "Total", value: total, hint: "created in selected dates", href: href("all") },
    { key: "lead" as const, label: "Lead", value: g.lead, hint: "new · no response", href: href("lead") },
    { key: "follow_up" as const, label: "Follow-up", value: g.followUp, hint: "responded · future · expected", href: href("follow_up") },
    { key: "took" as const, label: "Took plan/trial", value: g.took, hint: `${pct(g.took)} conversion`, href: href("took") },
    { key: "lost" as const, label: "Lost", value: g.lost, hint: `${pct(g.lost)} · lost or undeliverable`, href: href("lost") },
  ];
}

/** What the New inquiry sheet needs: the same on the header button and the empty list. */
async function sheetData() {
  const [{ defaultCountry, timezone }, sources, zones, catalog] = await Promise.all([
    getAppSettings(),
    listActiveLeadSources(),
    db
      .select({ name: deliveryZones.name, postalPrefixes: deliveryZones.postalPrefixes, slotWindow: deliveryZones.slotWindow, active: deliveryZones.active })
      .from(deliveryZones)
      .where(eq(deliveryZones.active, true)),
    loadCatalogSnapshot(),
  ]);
  return {
    defaultCountry,
    timeZone: timezone,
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

export async function newInquiryData() {
  const [sheet, canExport] = await Promise.all([sheetData(), can({ inquiry: ["export"] })]);
  return { sheet, canExport };
}

/** The page's URL with one owner swapped: the rest of the list's state stays. */
function ownerHref(search: Search, key: "leadOwner" | "renewalOwner", owner: string): string {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) {
    // A new lead owner starts the list at its first page.
    if (typeof v === "string" && k !== key && !(key === "leadOwner" && k === "page")) next.set(k, v);
  }
  next.set(key, owner);
  return `/dashboard/inquiries?${next.toString()}`;
}

const EVERYONE = [{ value: ME, label: "Me" }, { value: ALL_OWNERS, label: "All owners" }];

/** The Leads view's recommended leads for the card's owner (default: the signed-in user). Ignores the list's other filters. */
export async function nextLeadsData(search: Search) {
  const viewer = (await getSession())?.user.id;
  const { view } = await inquiriesFrame(search);
  if (!viewer || view === "renewals") return null;
  const { timezone, now, dayStart, dayEnd } = await clock();
  const leadOwner = search.leadOwner ?? ME;
  const scope = leadScope(leadOwner, viewer);
  const owner = (options: { value: string; label: string }[]) => ({ current: leadOwner, options: options.map((o) => ({ ...o, href: ownerHref(search, "leadOwner", o.value) })) });
  const base = {
    viewAllHref: `/dashboard/inquiries?queue=open&owner=${encodeURIComponent(leadOwner)}`,
    upcomingHref: `/dashboard/inquiries?queue=upcoming&owner=${encodeURIComponent(leadOwner)}`,
    timeZone: timezone,
    now,
    dayStart,
    dayEnd,
  };
  try {
    const [owners, { publicIds, total }] = await Promise.all([loadOwnerOptions(), inquiriesService.recommendedLeads(scope, dayStart, dayEnd, RECOMMENDATION_LIMIT)]);
    const rows = publicIds.length
      ? (await inquiriesService.listForPipeline(scope, { page: 0, size: publicIds.length }, undefined, undefined, inArray(inquiries.publicId, publicIds))).items
      : [];
    return { ...base, leads: publicIds.flatMap((id) => rows.filter((r) => r.publicId === id)), toAct: total, owner: owner([...EVERYONE, ...plain(owners)]), error: undefined };
  } catch (error) {
    console.error("Next leads failed to load", error);
    return { ...base, leads: [], toAct: 0, owner: owner(EVERYONE), error: "Something went wrong loading your leads. Try again." };
  }
}

/** The Renewals view's recommended plans for the card's owner (default: the signed-in user). Ignores the list's other filters. */
export async function nextRenewalsData(search: Search) {
  const session = await getSession();
  const viewer = session?.user.id;
  const { view } = await inquiriesFrame(search);
  if (!viewer || view !== "renewals") return null;
  const [visible, owners, { today, dayStart, dayEnd }, wallet, finance] = await Promise.all([
    resolveSessionVisibleOrgIds(session),
    loadOwnerOptions(),
    clock(),
    can({ wallet: ["read"] }),
    can({ finance: ["read"] }),
  ]);
  const renewalOwner = search.renewalOwner ?? ME;
  const scope = { visible, owner: resolveOwnerParam(renewalOwner, viewer) ?? null };
  const owner = (options: { value: string; label: string }[]) => ({ current: renewalOwner, options: options.map((o) => ({ ...o, href: ownerHref(search, "renewalOwner", o.value) })) });
  const base = { today, viewAllHref: "/dashboard/inquiries?view=renewals&queue=renew" };
  try {
    const { rows, total } = await recommendedRenewals(scope, today, { dayStart, dayEnd }, RECOMMENDATION_LIMIT);
    return { ...base, rows: hideRenewalMoney(rows, { wallet, finance }), toAct: total, owner: owner([...EVERYONE, ...plain(owners)]), error: undefined };
  } catch (error) {
    console.error("Next renewals failed to load", error);
    return { ...base, rows: [], toAct: 0, owner: owner(EVERYONE), error: "Something went wrong loading your renewals. Try again." };
  }
}

/** The Leads queue; null on the Renewals view. */
export async function leadQueueData(search: Search) {
  if ((await inquiriesFrame(search)).view === "renewals") return null;
  const [owners, { sources, subsources }, sheet, canReassignRecords, zones, { today: _today, dayStart, dayEnd }] = await Promise.all([
    loadOwnerOptions(),
    loadSourceOptions(),
    sheetData(),
    canReassign(),
    db.selectDistinct({ value: deliveryZones.name, label: deliveryZones.name }).from(deliveryZones).where(eq(deliveryZones.active, true)).orderBy(deliveryZones.name),
    clock(),
  ]);
  const options = { owners: plain(owners), sources: plain(sources), subsources: plain(subsources), zones: plain(zones) };
  const viewer = (await getSession())?.user.id;
  const { sp, bucket, queue, condition, page, bucketWhere } = await inquiryListQuery(search, viewer, inquirySpec(options));
  const sort = parseSort(
    sp,
    ["name", "owner", "stage", "source", "nextFollowUp", "created"],
    // Quick adds are worked through oldest first.
    { column: "created", dir: queue === "quick" ? "asc" : "desc" },
  );
  const [result, counts, staff] = await Promise.all([
    inquiriesService.listForPipeline(condition, page, sort, bucket ? undefined : { tab: queue, dayStart, dayEnd }, bucketWhere),
    inquiriesService.queueCounts(condition, dayStart, dayEnd),
    canReassignRecords ? listAssignableStaff() : [],
  ]);
  return { queue, counts, options, sheet, rows: result.items, total: result.total, page: page.page, size: page.size, sort, canReassign: canReassignRecords, staff, dayStart };
}

/** The Renewals queue: plans, not leads. Null without order:read or on the Leads view. Dates follow the top range, as the Renewals desk does. */
export async function renewalQueueData(search: Search) {
  if ((await inquiriesFrame(search)).view !== "renewals") return null;
  const session = await getSession();
  const [visible, owners, { timezone, today, dayStart, dayEnd }, wallet, finance] = await Promise.all([
    resolveSessionVisibleOrgIds(session),
    loadOwnerOptions(),
    clock(),
    can({ wallet: ["read"] }),
    can({ finance: ["read"] }),
  ]);
  const day = { dayStart, dayEnd };
  const queue = RENEWAL_QUEUES.find((q) => q === search.queue) ?? "renew";
  const f: RenewalsFilter = {
    ...parseRenewalsFilter(await withListDates(search)),
    tab: "renewals",
    type: null,
    dateBy: "last",
    ending: null,
    ended: null,
    status: null,
    renewed: null,
    owner: resolveOwnerParam(search.owner, session?.user.id) ?? null,
    ...renewalQueueFilter(queue),
  };
  const facet: FacetDef = { kind: "search", fields: ["fullName", "deploymentId", "phone"] };
  const { page } = parseFilterState([facet], search);
  const range = resolveRange(f, timezone);
  const [result, counts] = await Promise.all([
    listRenewals(visible, f, today, { page: page.page, size: page.size }, range, day),
    countTrackQueues(visible, f, today, range, day),
  ]);
  return { queue, counts, owners: plain(owners), rows: hideRenewalMoney(result.items, { wallet, finance }), total: result.total, page: page.page, size: page.size, today };
}

export async function inquiriesPageData(search: Search) {
  const [frame, stats, add, nextLeads, nextRenewals, leads, renewals] = await Promise.all([
    inquiriesFrame(search),
    inquiryStats(search),
    newInquiryData(),
    nextLeadsData(search),
    nextRenewalsData(search),
    leadQueueData(search),
    renewalQueueData(search),
  ]);
  return { ...frame, stats, add, nextLeads, nextRenewals, leads, renewals };
}

export async function inquiryImportSources() {
  return (await loadSourceOptions()).sources.map((s) => ({ key: s.value, label: String(s.label) }));
}
