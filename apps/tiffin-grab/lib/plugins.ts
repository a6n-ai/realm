import { dependents, type PluginCategory, type PluginMeta, type PluginRegistry, type PluginStatus } from "@foundry/commons/plugin";
import { PAYMENTS_PLUGIN } from "@foundry/payments/plugin";
import { CLOVER_PLUGIN_META } from "@foundry/clover/plugin";
import { GOOGLE_REVIEWS_PLUGIN_META } from "@foundry/google-reviews/plugin";
import { OPTIMOROUTE_PLUGIN_META } from "./optimoroute/plugin";
import { CARAVAN_PLUGIN_META } from "@foundry/caravan/plugin";
import { META_PIXEL_PLUGIN_META } from "@foundry/meta-pixel/plugin";
import { WHATSAPP_PLUGIN_META } from "@foundry/whatsapp/plugin";
import { GA_PLUGIN_META } from "@foundry/google-analytics/plugin";
import { GOOGLE_PLUGIN_META } from "./google/plugin";
import { MERCHANT_PLUGIN_META } from "./google/merchant/plugin";

// Stripe is added from Settings → Payment (provider catalog), not here.
export type AppPluginMeta = PluginMeta & { family?: "Google" };

/** Order here is the order cards render in. */
export const PLUGIN_METAS: readonly AppPluginMeta[] = [
  PAYMENTS_PLUGIN,
  CLOVER_PLUGIN_META,
  { ...GOOGLE_PLUGIN_META, family: "Google" },
  { ...MERCHANT_PLUGIN_META, family: "Google" },
  { ...GOOGLE_REVIEWS_PLUGIN_META, family: "Google" },
  { ...GA_PLUGIN_META, family: "Google" },
  OPTIMOROUTE_PLUGIN_META,
  CARAVAN_PLUGIN_META,
  META_PIXEL_PLUGIN_META,
  WHATSAPP_PLUGIN_META,
];

/** Installed plugins that would break without `id`, by the name the admin sees. */
export function uninstallBlockers(registry: PluginRegistry, id: string, statuses: Record<string, PluginStatus>): string[] {
  return dependents(registry, id)
    .filter((d) => statuses[d]?.installed)
    .map((d) => PLUGIN_METAS.find((m) => m.id === d)?.label ?? d);
}

/** The installed plugins that have a settings page, with the Google family kept apart from the rest. */
export function settingsPlugins(installedIds: readonly string[]): { google: AppPluginMeta[]; other: AppPluginMeta[] } {
  const installed = PLUGIN_METAS.filter((m) => m.settingsHref && installedIds.includes(m.id));
  return { google: installed.filter((m) => m.family === "Google"), other: installed.filter((m) => m.family !== "Google") };
}

/** Marketplace sections. While browsing, the Google plugins sit together whether installed or not. */
export function shelvesFor(
  matches: readonly AppPluginMeta[],
  isInstalled: (m: AppPluginMeta) => boolean,
  browsing: boolean,
): { title: string | null; items: readonly AppPluginMeta[] }[] {
  if (!browsing) return [{ title: null, items: matches }];
  const rest = matches.filter((m) => !m.family);
  return [
    { title: "Google", items: matches.filter((m) => m.family === "Google") },
    { title: "Installed", items: rest.filter(isInstalled) },
    { title: "Available", items: rest.filter((m) => !isInstalled(m)) },
  ].filter((s) => s.items.length);
}

export type { PluginCategory };
export const PLUGIN_CATEGORIES: readonly PluginCategory[] = ["Payments", "Marketing", "Operations"];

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
