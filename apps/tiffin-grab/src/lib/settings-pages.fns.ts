import { createServerFn } from "@tanstack/react-start";
import type { TabState, TabStates } from "@/app/(dashboard)/dashboard/settings/owner-assignment/form";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { parseSite } from "@/lib/brand";
import { db } from "@/db/d1/client";
import { caravanConnection } from "@/lib/caravan/connection";
import { listAllFaqsD1 } from "@/lib/landing/faqs.service.d1";
import { getProfitabilityAssumptions as getProfitabilityD1 } from "@/lib/analytics/profitability-settings.d1";
import { getOptimoRouteStatusD1 } from "@/lib/optimoroute/status.d1";
import { activeStaff, getLeadAssignment, getOptimoRouteConfig, inboundLeadSources, leadSourcesWithSubs, listConfig } from "@/lib/wire/settings-pages.d1";
import { getMealTypes } from "@/lib/wire/kitchen.d1";
import { cutoffChangesPageData, getAppSettings, getDefaultCountrySetting, getPauseDefaultsSetting, listCategoryCutoffs } from "@/lib/wire/settings.d1";
import { guard } from "./guarded";

export const loadGeneralSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [settings, rawCountry, pauseDefaults] = await Promise.all([getAppSettings(), getDefaultCountrySetting(), getPauseDefaultsSetting()]);
  return { timezone: settings.timezone, currency: settings.currency, defaultCountry: rawCountry, autoCountry: settings.defaultCountry, maxTiffinsPerTrip: settings.maxTiffinsPerTrip, moveWindowDays: settings.moveWindowDays, ...pauseDefaults };
});

export const loadCutoffSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [{ cutoffHour }, changes, categories] = await Promise.all([getAppSettings(), cutoffChangesPageData(), listCategoryCutoffs()]);
  return { cutoffHour, categories, ...changes };
});

export const loadCaravanSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return caravanConnection.status();
});

export const loadMealTypes = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return getMealTypes();
});

export const loadOptimoRouteSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [status, cfg] = await Promise.all([getOptimoRouteStatusD1(db, Boolean(process.env.OPTIMOROUTE_API_KEY?.trim())), getOptimoRouteConfig()]);
  // The config also holds server-side details.
  return { hasApiKey: status.hasApiKey, sendLoad: cfg.sendLoad, driverCodes: Object.entries(cfg.driverCodes) };
});

export const loadCosting = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return getProfitabilityD1(db);
});

export const loadLeadSources = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const { srcRows, subRows } = await leadSourcesWithSubs();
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
    inboundLeadSources(),
    activeStaff(),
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
    return { site, faqs: await listAllFaqsD1(db, await resolveSessionVisibleOrgIds(await getSession()), site) };
  });
