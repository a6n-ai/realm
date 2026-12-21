import { createWhatsApp, type WhatsAppDefaults } from "@foundry/whatsapp";
import { whatsappPlugin as plugin } from "@foundry/whatsapp/server";
import { integrationsConfigReadStore, integrationsConfigStore } from "@/lib/payments/integrations-config.d1";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import { BRAND_NAME, HEALTH_BRAND_NAME, type Brand } from "@/lib/brand";
import { db } from "@/db/d1/client";

const make = (site: Brand) =>
  createWhatsApp({
    store: siteConfigStore(integrationsConfigStore(db), site),
    readStore: siteConfigStore(integrationsConfigReadStore(db), site),
  });

// This app's WhatsApp: @foundry/whatsapp bound to tiffin-grab's integrations blob, one config per site.
export const whatsApp = make("tiffingrab");
const healthWhatsApp = make("healthgrab");

export const forSite = (site: Brand) => (site === "healthgrab" ? healthWhatsApp : whatsApp);
export const whatsappPlugin = () => plugin(whatsApp);

/** What a site uses until its settings say otherwise: a greeting about what it sells. The number is only ever the site's own. */
export const whatsappDefaults = (site: Brand): WhatsAppDefaults => ({
  greeting: site === "healthgrab" ? `Hi ${HEALTH_BRAND_NAME}! I'd like to know more about your meal plans.` : `Hi ${BRAND_NAME}! I'd like to know more about your tiffin plans.`,
});

export const resolveWhatsApp = (site: Brand) => forSite(site).resolve(whatsappDefaults(site));
export type WhatsAppResolver = typeof resolveWhatsApp;
