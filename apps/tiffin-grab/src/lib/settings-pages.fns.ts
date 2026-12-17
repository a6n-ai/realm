import { createServerFn } from "@tanstack/react-start";
import { and, asc, eq } from "drizzle-orm";
import type { TabState, TabStates } from "@/app/(dashboard)/dashboard/settings/owner-assignment/form";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { parseSite } from "@/lib/brand";
import { db } from "@/db/client";
import { leadSources, leadSubsources, users } from "@/db/schema";
import { listAllFaqs } from "@/lib/landing/faqs.service";
import { getLeadAssignment } from "@/lib/staff/lead-assignment-settings";
import { listConfig } from "@/lib/staff/owner-pool.service";
import { activeStaffWhere } from "@/lib/staff/staff-roster";
import { getProfitabilityAssumptions } from "@/lib/analytics/profitability-settings";
import { getMealTypes } from "@/lib/menu/meal-types-settings";
import { getOptimoRouteConfig, getOptimoRouteStatus } from "@/lib/optimoroute/config";
import { getAppSettings, getDefaultCountrySetting, getPauseDefaultsSetting } from "@/lib/settings";
import { listCategoryCutoffs } from "@/lib/settings/category-cutoff.service";
import { cutoffChangesPageData } from "@/lib/settings/cutoff-changes.service";
import { guard } from "./guarded";

export const loadGeneralSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [settings, rawCountry, pauseDefaults] = await Promise.all([getAppSettings(), getDefaultCountrySetting(), getPauseDefaultsSetting()]);
  return { timezone: settings.timezone, currency: settings.currency, defaultCountry: rawCountry, autoCountry: settings.defaultCountry, ...pauseDefaults };
});

export const loadCutoffSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [{ cutoffHour }, changes, categories] = await Promise.all([getAppSettings(), cutoffChangesPageData(), listCategoryCutoffs()]);
  return { cutoffHour, categories, ...changes };
});

export const loadMealTypes = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return getMealTypes();
});

export const loadOptimoRouteSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [status, cfg] = await Promise.all([getOptimoRouteStatus(), getOptimoRouteConfig()]);
  // The config also holds server-side details.
  return { hasApiKey: status.hasApiKey, sendLoad: cfg.sendLoad, driverCodes: Object.entries(cfg.driverCodes) };
});

export const loadCosting = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return getProfitabilityAssumptions();
});

export const loadLeadSources = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [srcRows, subRows] = await Promise.all([
    db
      .select({ id: leadSources.id, publicId: leadSources.publicId, key: leadSources.key, label: leadSources.label, isInbound: leadSources.isInbound, active: leadSources.active })
      .from(leadSources)
      .orderBy(asc(leadSources.label)),
    db
      .select({ publicId: leadSubsources.publicId, sourceId: leadSubsources.sourceId, key: leadSubsources.key, label: leadSubsources.label, active: leadSubsources.active })
      .from(leadSubsources)
      .orderBy(asc(leadSubsources.label)),
  ]);
  return srcRows.map((s) => ({
    publicId: s.publicId,
    key: s.key,
    label: s.label,
    isInbound: s.isInbound,
    active: s.active,
    subs: subRows.filter((ss) => ss.sourceId === s.id).map((ss) => ({ publicId: ss.publicId, key: ss.key, label: ss.label, active: ss.active })),
  }));
});

export const loadOwnerAssignment = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [cfg, sources, staff, inquiryConfig, orderConfig, ticketConfig] = await Promise.all([
    getLeadAssignment(),
    db.select({ key: leadSources.key, label: leadSources.label }).from(leadSources).where(and(eq(leadSources.active, true), eq(leadSources.isInbound, true))),
    db.select({ userId: users.id, publicId: users.publicId, name: users.name }).from(users).where(activeStaffWhere()),
    listConfig("inquiry"),
    listConfig("order"),
    listConfig("ticket"),
  ]);
  const staffOptions = staff.map((s) => ({ userId: String(s.userId), publicId: s.publicId, name: s.name }));
  const idByPublicId = new Map(staffOptions.map((s) => [s.publicId, s.userId]));
  const pools = (rows: typeof inquiryConfig) => {
    const out: TabState["pools"] = { "": {} };
    for (const row of rows) {
      const userId = idByPublicId.get(row.userPublicId);
      if (userId) (out[row.sourceKey ?? ""] ??= {})[userId] = row.weight;
    }
    return out;
  };
  const initial: TabStates = {
    inquiry: { strategy: cfg.strategy, perSource: cfg.perSource, pools: pools(inquiryConfig) },
    order: { strategy: cfg.orders?.strategy ?? "round_robin", perSource: {}, pools: pools(orderConfig) },
    ticket: { strategy: cfg.tickets?.strategy ?? "round_robin", perSource: {}, pools: pools(ticketConfig) },
  };
  return { initial, sources, staff: staffOptions, cursor: cfg.cursor };
});

export const loadFaqs = createServerFn({ method: "GET" })
  .validator((raw: unknown) => parseSite(typeof raw === "string" ? raw : undefined))
  .handler(async ({ data: site }) => {
    await guard({ settings: ["read"] });
    return { site, faqs: await listAllFaqs(await resolveSessionVisibleOrgIds(await getSession()), site) };
  });
