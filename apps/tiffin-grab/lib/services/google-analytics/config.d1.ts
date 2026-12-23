import { createGoogleAnalytics } from "@foundry/google-analytics";
import { integrationsMasterKey, gaMeasurementId } from "@/lib/runtime/env";
import { googleAnalyticsPlugin as plugin } from "@foundry/google-analytics/server";
import { integrationsConfigReadStore, integrationsConfigStore } from "@/lib/payments/integrations-config.d1";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import type { Brand } from "@/lib/brand";
import { db } from "@/db/d1/client";

// GA_MEASUREMENT_ID keeps the main site tracked until the plugin is installed, which copies it in.
// It never applies to HealthGrab.
const make = (site: Brand) =>
  createGoogleAnalytics({
    store: siteConfigStore(integrationsConfigStore(db), site),
    readStore: siteConfigStore(integrationsConfigReadStore(db), site),
    masterKey: integrationsMasterKey,
    legacyMeasurementId: site === "tiffingrab" ? gaMeasurementId : () => null,
  });

// This app's GA4: @foundry/google-analytics bound to tiffin-grab's integrations blob and master key.
export const googleAnalytics = make("tiffingrab");
const healthAnalytics = make("healthgrab");

/** The GA instance for a site. */
export const forSite = (site: Brand) => (site === "healthgrab" ? healthAnalytics : googleAnalytics);

export const googleAnalyticsPlugin = () => plugin(googleAnalytics);
export const updateGaConfig = googleAnalytics.update;
export const getGaStatus = googleAnalytics.status;
