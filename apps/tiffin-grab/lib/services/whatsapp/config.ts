import { createWhatsApp, type WhatsAppDefaults } from "@foundry/whatsapp";
import { whatsappPlugin as plugin } from "@foundry/whatsapp/server";
import { integrationsConfigReadStore, integrationsConfigStore } from "@/lib/payments/integrations-config";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import { BRAND_NAME, HEALTH_BRAND_NAME, SUPPORT_E164, type Brand } from "@/lib/brand";

const make = (site: Brand) =>
  createWhatsApp({
    store: siteConfigStore(integrationsConfigStore, site),
    readStore: siteConfigStore(integrationsConfigReadStore, site),
  });

// This app's WhatsApp: @foundry/whatsapp bound to tiffin-grab's integrations blob, one config per site.
export const whatsApp = make("tiffingrab");
const healthWhatsApp = make("healthgrab");

export const forSite = (site: Brand) => (site === "healthgrab" ? healthWhatsApp : whatsApp);
export const whatsappPlugin = () => plugin(whatsApp);

/** What a site uses until its settings say otherwise: the support number and a greeting about what it sells. */
export const whatsappDefaults = (site: Brand): WhatsAppDefaults =>
  site === "healthgrab"
    ? { e164: SUPPORT_E164, greeting: `Hi ${HEALTH_BRAND_NAME}! I'd like to know more about your meal plans.` }
    : { e164: SUPPORT_E164, greeting: `Hi ${BRAND_NAME}! I'd like to know more about your tiffin plans.` };

export const resolveWhatsApp = (site: Brand) => forSite(site).resolve(whatsappDefaults(site));
