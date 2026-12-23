import { resolveStatuses } from "@foundry/crm/server";
import { PAYMENTS_PLUGIN_ID } from "@foundry/payments/plugin";
import { PLUGINS } from "@/lib/plugins.server";
import { ensurePaymentCatalog, getAppClock, getDefaultPrices, getIntegrationsConfig } from "@/lib/services/app-settings.service";
import { personalizationService } from "@/lib/services/personalization.service";
import { notFound } from "@/lib/web/navigation";

export async function generalPageData() {
  const { timezone, currency } = await getAppClock();
  return { timezone, currency };
}

export async function pricingPageData() {
  const [prices, { currency }] = await Promise.all([getDefaultPrices(), getAppClock()]);
  return { prices, currency };
}

export async function personalizationPageData() {
  return { questions: await personalizationService.listAdmin() };
}

/** Installed or not, and a label: never the plugin's stored config. */
export async function integrationsPageData() {
  const all = await resolveStatuses(PLUGINS);
  const statuses = Object.fromEntries(
    Object.entries(all).map(([id, s]) => [id, { installed: Boolean(s.installed), ...(s.statusLabel ? { statusLabel: s.statusLabel } : {}) }]),
  );
  return { statuses };
}

export async function paymentsShellPageData() {
  const [integrations] = await Promise.all([getIntegrationsConfig(), ensurePaymentCatalog()]);
  const flag = integrations[PAYMENTS_PLUGIN_ID] as { installed?: boolean } | undefined;
  return { active: Boolean(flag?.installed) };
}

/** The form edits and saves the whole config, so every method comes, but only the fields the form shows. */
export async function paymentMethodPageData(methodId: string) {
  if (methodId !== "cash" && methodId !== "etransfer") notFound();
  const cfg = await ensurePaymentCatalog();
  if (!cfg.methods.some((m) => m.id === methodId)) notFound();
  return {
    activeMethodId: methodId,
    config: {
      defaultMethodId: cfg.defaultMethodId,
      methods: cfg.methods.map((m) => ({
        id: m.id,
        kind: m.kind,
        enabled: m.enabled,
        label: m.label,
        instructions: m.instructions,
        payeeHandle: m.payeeHandle,
        requireProof: m.requireProof,
        taxes: m.taxes.map((t) => ({ name: t.name, ratePct: t.ratePct })),
      })),
    },
  };
}
