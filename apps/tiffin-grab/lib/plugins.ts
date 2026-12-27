import { dependents, type PluginMeta, type PluginRegistry, type PluginStatus } from "@foundry/commons/plugin";
import { findMethod, type PaymentConfig } from "@foundry/payments";
import { CASH_PLUGIN, ETRANSFER_PLUGIN, STRIPE_PLUGIN } from "@foundry/payments/plugin";
import { CLOVER_PLUGIN_META } from "@foundry/clover/plugin";
import { GOOGLE_REVIEWS_PLUGIN_META } from "@foundry/google-reviews/plugin";
import { OPTIMOROUTE_PLUGIN_META } from "./optimoroute/plugin";
import { CARAVAN_PLUGIN_META } from "@foundry/caravan/plugin";
import { META_PIXEL_PLUGIN_META } from "@foundry/meta-pixel/plugin";
import { WHATSAPP_PLUGIN_META } from "@foundry/whatsapp/plugin";
import { GA_PLUGIN_META } from "@foundry/google-analytics/plugin";
import { GOOGLE_PLUGIN_META } from "./google/plugin";
import { MERCHANT_PLUGIN_META } from "./google/merchant/plugin";

const payment = (meta: PluginMeta): PluginMeta => ({ ...meta, settingsHref: `/dashboard/settings/payments/${meta.id}` });

/** Order here is the order cards render in. */
export const PLUGIN_METAS: readonly PluginMeta[] = [
  payment(CASH_PLUGIN),
  payment(ETRANSFER_PLUGIN),
  payment(STRIPE_PLUGIN),
  CLOVER_PLUGIN_META,
  GOOGLE_PLUGIN_META,
  MERCHANT_PLUGIN_META,
  GOOGLE_REVIEWS_PLUGIN_META,
  GA_PLUGIN_META,
  OPTIMOROUTE_PLUGIN_META,
  CARAVAN_PLUGIN_META,
  META_PIXEL_PLUGIN_META,
  WHATSAPP_PLUGIN_META,
];

/** The plugin whose own settings page this is. */
export const pluginAt = (pathname: string) => PLUGIN_METAS.find((m) => m.settingsHref === pathname.replace(/\/$/, ""));

/** Ways to pay are switched on and off on their own page: removing Stripe there asks first, because it deletes the keys and the webhook. */
export const PAYMENT_PLUGIN_IDS: readonly string[] = [CASH_PLUGIN.id, ETRANSFER_PLUGIN.id, STRIPE_PLUGIN.id];

/** What the payment cards say. `stripe` is the Stripe plugin's own status. */
export function paymentStatuses(cfg: PaymentConfig, stripe: PluginStatus | undefined): Record<string, PluginStatus> {
  const on = (id: string) => Boolean(findMethod(cfg, id)?.enabled);
  const manual = (id: string): PluginStatus => (on(id) ? { installed: true, statusLabel: cfg.defaultMethodId === id ? "On · Default" : "On" } : { installed: false });
  const connected = stripe?.installed && stripe.statusLabel?.startsWith("Connected");
  return {
    cash: manual("cash"),
    etransfer: manual("etransfer"),
    // Connected keys take no cards until the switch on the Stripe page is on.
    stripe: connected ? { installed: true, statusLabel: on("stripe") ? stripe.statusLabel : "Connected · not on at checkout" } : { installed: false },
  };
}

/** Installed plugins that would break without `id`, by the name the admin sees. */
export function uninstallBlockers(registry: PluginRegistry, id: string, statuses: Record<string, PluginStatus>): string[] {
  return dependents(registry, id)
    .filter((d) => statuses[d]?.installed)
    .map((d) => PLUGIN_METAS.find((m) => m.id === d)?.label ?? d);
}

/** Categorical identity only (icon tiles), each with its dark pair. */
export const TONES = {
  gray: "bg-zinc-500 text-white dark:bg-zinc-600",
  red: "bg-red-500 text-white dark:bg-red-600",
  orange: "bg-orange-500 text-white dark:bg-orange-600",
  amber: "bg-amber-500 text-white dark:bg-amber-600",
  green: "bg-green-600 text-white dark:bg-green-700",
  emerald: "bg-emerald-600 text-white dark:bg-emerald-700",
  teal: "bg-teal-600 text-white dark:bg-teal-700",
  sky: "bg-sky-500 text-white dark:bg-sky-600",
  blue: "bg-blue-600 text-white dark:bg-blue-700",
  indigo: "bg-indigo-500 text-white dark:bg-indigo-600",
  pink: "bg-pink-500 text-white dark:bg-pink-600",
} as const;
export type Tone = keyof typeof TONES;
