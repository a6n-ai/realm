import { formatMoney } from "@foundry/commons";
import { STORE_SECTIONS } from "@/app/(dashboard)/dashboard/settings/google-merchant/store-sections";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { googleConnection } from "@/lib/google/config";
import { publicOrigin } from "@/lib/routing/apex";
import { getAppSettings } from "@/lib/settings";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { googleMerchant, merchantDeps } from "./config";
import { loadDetails, loadImages } from "./details-store";
import { buildProducts, deliveryCharge, listedSizes } from "./products";
import { setupSteps } from "./setup-steps";
import { loadStore } from "./store-config";

const detailsOf = (p: ReturnType<typeof buildProducts>["items"][number] | undefined) => ({
  title: p?.title ?? "",
  description: p?.description ?? "",
  link: p?.link ?? "",
  brand: p?.brand ?? "",
  productType: p?.productType ?? "",
  googleCategory: p?.googleCategory ?? "",
});

/** What the Merchant Center settings page shows, named field by field: never a stored config blob. */
export async function googleMerchantPageData() {
  const [cfg, google, catalog, trial, { currency, timezone }, saved, photos] = await Promise.all([
    googleMerchant.get(),
    googleConnection.status(),
    loadCatalogSnapshot(),
    getTrialSettings(),
    getAppSettings(),
    loadDetails(),
    loadImages(),
  ]);
  const store = await loadStore();
  // What each listing says with nothing changed: the placeholders of the edit form.
  const defaults = new Map(buildProducts({ catalog, trial, currency, origin: publicOrigin(), images: {} }).items.map((i) => [i.offerId, i]));
  const rows = listedSizes(catalog, trial).map((s) => ({
    key: s.key,
    name: s.name,
    trial: s.trial,
    price: formatMoney(s.price, currency),
    delivery: formatMoney(deliveryCharge(catalog, s.price), currency),
    link: saved[s.key]?.link ?? `${publicOrigin()}/pricing`,
    imageUrl: photos[s.key] ?? null,
    defaults: detailsOf(defaults.get(s.key)),
    saved: saved[s.key] ?? {},
  }));
  const googleReady = google.installed && google.keyReadable;
  const live = merchantDeps.canPublish();
  const postal = [...new Set(catalog.zones.filter((z) => z.active).flatMap((z) => z.postalPrefixes))].sort();
  const connected = cfg.installed && Boolean(cfg.accountId && cfg.dataSource);
  // Sent counts only while nothing was saved after it: a section changed since it was sent still has to go.
  const businessSent = STORE_SECTIONS.filter((sec) => {
    const sent = store.pushedAt[sec.area];
    return sent && !((store.savedAt[sec.area] ?? 0) > sent);
  }).length;
  const when = (at: number) => new Date(at).toLocaleString("en-CA", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" });
  return {
    setup: setupSteps({
      googleReady,
      connected,
      photos: { have: rows.filter((r) => r.imageUrl).length, total: rows.length },
      businessSent,
      listingsSynced: Boolean(cfg.lastSyncAt && cfg.pushed.length > 0),
    }),
    installed: cfg.installed,
    googleReady,
    live,
    mocked: live && !publicOrigin().startsWith("https://"),
    connected,
    accountId: cfg.accountId ?? null,
    listed: cfg.pushed.length,
    lastSync: cfg.lastSyncAt ? when(cfg.lastSyncAt) : null,
    lastError: cfg.lastError ?? null,
    syncLog: cfg.syncLog,
    syncStartedAt: cfg.syncStartedAt,
    timezone,
    rows,
    store: { saved: store.saved, defaults: store.defaults, pushedAt: store.pushedAt, savedAt: store.savedAt },
    // Not available through the API: entered in Merchant Center by hand.
    values: [
      { label: "Service account email to add as a user", value: google.clientEmail ?? "Upload a key under Settings, then Google" },
      { label: "Postal codes served (first characters)", value: postal.join(", ") || "None set" },
    ],
  };
}
