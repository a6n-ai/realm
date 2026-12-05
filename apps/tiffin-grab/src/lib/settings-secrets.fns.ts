import { CloverApiClient, getCloverConnection, loadCloverAppCredentialsFromEnv, setCloverConnection, toPublicCloverConnection } from "@foundry/clover";
import { resolveStatuses } from "@foundry/crm/server";
import { findMethod } from "@foundry/payments";
import { PAYMENT_PROVIDERS } from "@foundry/payments/providers";
import { listTaxCodes, parseStripeConfig } from "@foundry/payments/stripe";
import { createServerFn } from "@tanstack/react-start";
import { notFound, redirect } from "next/navigation";
import { loadEmailTypes, loadStreams, trackingAvailable } from "@/app/(dashboard)/dashboard/settings/email-tracking/data";
import type { StripeView } from "@/app/(dashboard)/dashboard/settings/payments/stripe/stripe-settings-form";
import { parseSite } from "@/lib/brand";
import { googleConnection } from "@/lib/google/config";
import { getIntegrationsConfig, installedPlugins, integrationsConfigStore } from "@/lib/payments/integrations-config";
import { ensurePaymentCatalog, getPaymentConfig } from "@/lib/payments/payment-config";
import { stripeRuntime } from "@/lib/payments/stripe";
import { PLUGINS } from "@/lib/plugins.server";
import { forSite } from "@/lib/services/meta-pixel/config";
import { getProvinceTaxes } from "@/lib/tax/province-taxes";
import { guard } from "./guarded";

// Loaders of the settings pages that sit on stored secrets. Each returns named fields only: never a config blob.
const site = (raw: unknown) => parseSite(typeof raw === "string" ? raw : undefined);

export const loadMarketplace = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const statuses = await resolveStatuses(PLUGINS);
  return Object.fromEntries(Object.entries(statuses).map(([id, s]) => [id, { installed: s.installed, statusLabel: s.statusLabel }]));
});

export const loadPaymentsHub = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] }); // the settings layout\'s check
  await guard({ finance: ["manage"] });
  const [cfg, provinceTaxes, plugins] = await Promise.all([ensurePaymentCatalog(), getProvinceTaxes(), installedPlugins()]);
  return { methods: cfg.methods.map((m) => ({ id: m.id, label: m.label, enabled: m.enabled })), defaultMethodId: cfg.defaultMethodId, customizedProvinces: Object.keys(provinceTaxes).length, plugins };
});

export const loadPaymentMethod = createServerFn({ method: "GET" })
  .validator((raw: unknown) => String(raw))
  .handler(async ({ data: methodId }) => {
    await guard({ settings: ["read"] }); // the settings layout\'s check
    await guard({ finance: ["manage"] });
    if (methodId !== "cash" && methodId !== "etransfer") notFound();
    const cfg = await ensurePaymentCatalog();
    if (cfg.methods.length === 0) redirect("/dashboard/settings/payments");
    if (!cfg.methods.some((m) => m.id === methodId)) notFound();
    return { cfg, methodId };
  });

export const loadProviderCatalog = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] }); // the settings layout\'s check
  await guard({ finance: ["manage"] });
  const [cfg, statuses] = await Promise.all([getPaymentConfig(), resolveStatuses(PLUGINS)]);
  const methodIds = cfg.methods.map((m) => m.id);
  return {
    installedIds: PAYMENT_PROVIDERS.filter((p) => (p.requiresPlugin ? statuses[p.requiresPlugin]?.installed : methodIds.includes(p.id))).map((p) => p.id),
    blockedPluginIds: Object.entries(statuses).filter(([, s]) => !s.installed).map(([id]) => id),
  };
});

export const loadCheckoutRules = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] }); // the settings layout\'s check
  await guard({ finance: ["manage"] });
  return getProvinceTaxes();
});

export const loadStripeSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] }); // the settings layout\'s check
  await guard({ finance: ["manage"] });
  const blob = await getIntegrationsConfig();
  const raw = blob["stripe"] as { installed?: boolean } | undefined;
  if (!raw?.installed) notFound();
  const cfg = parseStripeConfig(raw);
  const [rt, payCfg] = await Promise.all([stripeRuntime(), getPaymentConfig()]);
  let taxCodes: StripeView["taxCodes"] = [];
  if (rt) {
    try {
      taxCodes = (await listTaxCodes(rt.stripe)).filter((c) => /food|meal|prepared/i.test(`${c.name} ${c.description}`));
    } catch {
      taxCodes = [];
    }
  }
  // Redacted, as on the Next page: no key, envelope, webhook secret or publishable key crosses to the client.
  const view: StripeView = {
    connected: !!cfg.accountId,
    enabled: !!findMethod(payCfg, "stripe")?.enabled,
    unhealthy: !!cfg.accountId && rt == null,
    hint: cfg.secretKeyHint ?? null,
    livemode: cfg.livemode ?? false,
    accountId: cfg.accountId ?? null,
    lastEventAt: cfg.lastEventAt ?? null,
    methodLabel: cfg.methodLabel,
    tax: cfg.tax,
    surcharge: cfg.surcharge,
    taxCodes,
  };
  return view;
});

export const loadTrackingSummary = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const types = await loadEmailTypes();
  return types === null ? null : { count: types.filter((t) => t.tracked).length, available: trackingAvailable() };
});

export const loadTrackedEmails = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const available = trackingAvailable();
  return { available, types: available ? await loadEmailTypes() : null };
});

export const loadEmailRouting = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  return loadStreams();
});

export const loadClover = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const connection = await getCloverConnection(integrationsConfigStore);
  const clover = toPublicCloverConnection(connection);
  const credentials = loadCloverAppCredentialsFromEnv();
  const apiTokenMode = connection.authMode === "apiToken";
  let merchantName: string | undefined;
  // API-token mode carries its own credential, so it needs no app env creds.
  if (clover.connected && (apiTokenMode ? Boolean(connection.apiToken) : Boolean(credentials))) {
    try {
      const client = new CloverApiClient({
        credentials: apiTokenMode ? undefined : credentials!,
        connection,
        onTokensRefreshed: apiTokenMode
          ? undefined
          : async (tokens) => {
              const latest = await getCloverConnection(integrationsConfigStore);
              await setCloverConnection(integrationsConfigStore, { ...latest, tokens, connected: true });
            },
      });
      merchantName = (await client.getMerchant()).name;
    } catch {
      // Best-effort — panel still renders merchant id without display name.
    }
  }
  return { clover, merchantName, credentialsConfigured: Boolean(credentials) };
});

export const loadGoogle = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const s = await googleConnection.status();
  return { installed: s.installed, hasKey: s.hasKey, keyReadable: s.keyReadable, hasEncryptionKey: s.hasEncryptionKey, projectId: s.projectId, clientEmail: s.clientEmail };
});

export const loadMetaPixel = createServerFn({ method: "GET" })
  .validator(site)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const s = await forSite(data).status();
    return {
      site: data,
      pixelId: s.pixelId,
      testEventCode: s.testEventCode,
      hasEncryptionKey: s.hasEncryptionKey,
      hasToken: s.hasToken,
      tokenReadable: s.tokenReadable,
      leadgenVerifyTokenSet: s.leadgenVerifyTokenSet,
      hasPageAccessToken: s.hasPageAccessToken,
      pageAccessTokenReadable: s.pageAccessTokenReadable,
      hasAppSecret: s.hasAppSecret,
    };
  });
