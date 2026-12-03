import { createServerFn } from "@tanstack/react-start";
import { getProfitabilityAssumptions } from "@/lib/analytics/profitability-settings";
import { getMealTypes } from "@/lib/menu/meal-types-settings";
import { getOptimoRouteConfig, getOptimoRouteStatus } from "@/lib/optimoroute/config";
import { getAppSettings, getDefaultCountrySetting, getPauseDefaultsSetting } from "@/lib/settings";
import { guard } from "./guarded";

// Loaders of the pilot settings pages: the same permission and the same reads as each Next page.
export const loadGeneralSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [settings, rawCountry, pauseDefaults] = await Promise.all([getAppSettings(), getDefaultCountrySetting(), getPauseDefaultsSetting()]);
  return { timezone: settings.timezone, cutoffHour: settings.cutoffHour, currency: settings.currency, defaultCountry: rawCountry, autoCountry: settings.defaultCountry, ...pauseDefaults };
});

export const loadMealTypes = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return getMealTypes();
});

export const loadOptimoRouteSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const [status, cfg] = await Promise.all([getOptimoRouteStatus(), getOptimoRouteConfig()]);
  // Only what the page shows; the config also holds server-side details.
  return { hasApiKey: status.hasApiKey, sendLoad: cfg.sendLoad, driverCodes: Object.entries(cfg.driverCodes) };
});

export const loadCosting = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return getProfitabilityAssumptions();
});
