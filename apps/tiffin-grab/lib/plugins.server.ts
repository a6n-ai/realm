import type { PluginRegistry } from "@foundry/crm/server";
import { cloverPlugin } from "@foundry/clover/server";
import { paymentsPlugin } from "@foundry/payments/server";
import { stripePlugin } from "@foundry/payments/stripe";
import { googleReviewsPlugin } from "@foundry/google-reviews/server";
import { stripeDeps } from "@/lib/payments/stripe.d1";
import { googlePlugin } from "./google/plugin.server";
import { merchantPlugin } from "./google/merchant/plugin.server";
import { optimoRoutePlugin } from "./optimoroute/plugin.server";
import { caravanPlugin } from "@foundry/caravan/server";
import { caravanDeps } from "./caravan/connection";
import { metaPixelPlugin } from "./services/meta-pixel/config.d1";
import { whatsappPlugin } from "./services/whatsapp/config.d1";
import { googleAnalyticsPlugin } from "./services/google-analytics/config.d1";
import { getIntegrationsConfigFresh, setIntegrationsConfig, integrationsConfigStore } from "@/lib/wire/config-modules.d1";
import { getPaymentConfig, ensurePaymentCatalog } from "@/lib/wire/config-modules.d1";

const payments = paymentsPlugin({
  integrations: { get: getIntegrationsConfigFresh, set: setIntegrationsConfig },
  payments: { get: getPaymentConfig },
});

export const PLUGINS: PluginRegistry = [
  {
    ...payments,
    async install() {
      await payments.install();
      await ensurePaymentCatalog();
    },
  },
  {
    ...stripePlugin(stripeDeps),
    async install() {
      await stripePlugin(stripeDeps).install();
      await ensurePaymentCatalog();
    },
  },
  cloverPlugin(integrationsConfigStore),
  googlePlugin(),
  merchantPlugin(),
  // Reviews call Places through the Google connection. Checked on install and when removing Google.
  { ...googleReviewsPlugin(integrationsConfigStore), requires: ["google"] },
  optimoRoutePlugin(),
  caravanPlugin(caravanDeps),
  metaPixelPlugin(),
  whatsappPlugin(),
  googleAnalyticsPlugin(),
];
