import Link from "next/link";
import { Suspense } from "react";
import { StoreIcon } from "lucide-react";
import { formatMoney } from "@foundry/commons";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { PageHeader } from "@/components/ds";
import { AdminNotice } from "@/components/ds/admin-notice";
import { requirePagePermission } from "@/lib/auth/guards";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { googleConnection } from "@/lib/google/config";
import { googleMerchant, merchantDeps } from "@/lib/google/merchant/config";
import { loadDetails, loadImages } from "@/lib/google/merchant/details-store";
import { setupSteps } from "@/lib/google/merchant/setup-steps";
import { loadStore } from "@/lib/google/merchant/store-config";
import { buildProducts, deliveryCharge, listedSizes } from "@/lib/google/merchant/products";
import { publicOrigin } from "@/lib/routing/apex";
import { GOOGLE_SETTINGS_HREF } from "@/lib/google/plugin";
import { getAppSettings } from "@/lib/settings";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { GoogleStatus, GoogleStatusSkeleton } from "./google-status";
import { DisconnectButton, MerchantConnectForm, RefreshStatusButton, SyncPanel } from "./merchant-forms";
import { MerchantProductsTable, type ProductRow } from "./merchant-products";
import { StoreSection } from "./merchant-store-form";
import { NextStep } from "./next-step";
import { SettingsCard } from "./settings-card";
import { STORE_SECTIONS } from "./store-sections";

const HELP = "https://support.google.com/merchants/answer/";
const SETUP: { text: string; help?: string }[] = [
  { text: "Sign up at merchants.google.com and fill in the business information.", help: `${HELP}188924` },
  { text: "Verify the website (HTML tag, file or Search Console), then claim it. Only one account can claim a website.", help: `${HELP}176793` },
  { text: "Add shipping for Canada that matches what the checkout charges.", help: `${HELP}6069284` },
  { text: "Add the return policy under Products & store, then Shipping and returns.", help: `${HELP}14011730` },
  { text: "In Google Cloud, enable Merchant API." },
  { text: "In Merchant Center, add the service account email as a user with Admin access." },
  { text: "Connect here with the account ID, upload an image for each meal size, then press Sync now." },
];

const detailsOf = (p: ReturnType<typeof buildProducts>["items"][number] | undefined) => ({
  title: p?.title ?? "",
  description: p?.description ?? "",
  link: p?.link ?? "",
  brand: p?.brand ?? "",
  productType: p?.productType ?? "",
  googleCategory: p?.googleCategory ?? "",
});
export default async function GoogleMerchantSettingsPage() {
  await requirePagePermission({ settings: ["read"] });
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
  const sizes = listedSizes(catalog, trial);
  // What each listing says with nothing changed: the placeholders of the edit form.
  const defaults = new Map(buildProducts({ catalog, trial, currency, origin: publicOrigin(), images: {} }).items.map((i) => [i.offerId, i]));
  const rows: ProductRow[] = sizes.map((s) => ({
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
  const mocked = live && !publicOrigin().startsWith("https://");
  const postal = [...new Set(catalog.zones.filter((z) => z.active).flatMap((z) => z.postalPrefixes))].sort();
  // Not available through the API: entered in Merchant Center by hand.
  const values: { label: string; value: string }[] = [
    { label: "Service account email to add as a user", value: google.clientEmail ?? "Upload a key under Settings, then Google" },
    { label: "Postal codes served (first characters)", value: postal.join(", ") || "None set" },
  ];
  const connected = cfg.installed && Boolean(cfg.accountId && cfg.dataSource);
  // Sent counts only while nothing was saved after it: a section changed since it was sent still has to go.
  const businessSent = STORE_SECTIONS.filter((sec) => {
    const sent = store.pushedAt[sec.area];
    return sent && !((store.savedAt[sec.area] ?? 0) > sent);
  }).length;
  const setup = setupSteps({
    googleReady,
    connected,
    photos: { have: rows.filter((r) => r.imageUrl).length, total: rows.length },
    businessSent,
    listingsSynced: Boolean(cfg.lastSyncAt && cfg.pushed.length > 0),
  });
  const when = (at: number) => new Date(at).toLocaleString("en-CA", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <PageHeader icon={StoreIcon} title="Google Merchant Center" subtitle="List your meal sizes on Google." />
      <NextStep {...setup} />
      {!cfg.installed ? (
        <AdminNotice tone="warning" title="Google Merchant Center is not installed" action={<Button variant="outline" size="sm" render={<Link href="/dashboard/settings/integrations" />}>Open marketplace</Button>}>
          Install it from the marketplace before connecting an account.
        </AdminNotice>
      ) : null}
      {!googleReady ? (
        <AdminNotice
          tone="warning"
          title="Google is not connected"
          action={<Button variant="outline" size="sm" render={<Link href={GOOGLE_SETTINGS_HREF} />}>Connect Google</Button>}
        >
          Upload a service account key before connecting Merchant Center.
        </AdminNotice>
      ) : null}
      {!live ? (
        <AdminNotice tone="warning" title="Sending to Google is off here">
          This copy of the app is not the live site, so Connect, Sync and Claim are refused.
        </AdminNotice>
      ) : mocked ? (
        <AdminNotice tone="warning" title="Google is mocked on this machine">
          Answers on this page come from a local stand-in. Nothing reaches Google.
        </AdminNotice>
      ) : null}
      {cfg.lastError ? (
        <AdminNotice tone="danger" title="The last sync failed">
          {cfg.lastError}
        </AdminNotice>
      ) : null}

      <SettingsCard
        id="account"
        title="Account"
        description="The Merchant Center account your listings go to."
        status={connected ? <Badge variant="success">Connected</Badge> : <Badge variant="warning">Not connected</Badge>}
        hint="Connects with the service account saved under Settings, Google."
        action={cfg.accountId ? <DisconnectButton /> : null}
      >
        <MerchantConnectForm accountId={cfg.accountId ?? ""} disabled={!cfg.installed || !googleReady || !live} />
      </SettingsCard>

      <SettingsCard
        id="sync"
        title="Sync"
        description="Listings sync once a day on their own. Send them now, or send the store's business info saved below."
        status={cfg.lastSyncAt ? <Badge variant="outline">{cfg.pushed.length} listed, {when(cfg.lastSyncAt)}</Badge> : <Badge variant="warning">Never synced</Badge>}
      >
        <SyncPanel disabled={!connected || !googleReady || !live} log={cfg.syncLog} startedAt={cfg.syncStartedAt} timezone={timezone} />
      </SettingsCard>

      <SettingsCard
        id="listings"
        title="Listings"
        description="One listing per meal size, at its per-tiffin price. The photo comes from the meal size. A size without one is listed without it until you add it. Changes apply at the next sync."
        status={<Badge variant={rows.every((r) => r.imageUrl) && rows.length > 0 ? "success" : "warning"}>{rows.filter((r) => r.imageUrl).length} of {rows.length} with photos</Badge>}
      >
        <MerchantProductsTable rows={rows} />
      </SettingsCard>

      <div id="store" className="grid scroll-mt-24 gap-6">
        <div className="flex flex-col gap-1 pt-2">
          <h2 className="text-lg font-semibold tracking-tight">Store settings</h2>
          <p className="text-muted-foreground text-sm">What Merchant Center needs to know about the business. Save each part here, then press Sync business info above to send them all.</p>
        </div>
        {STORE_SECTIONS.map((section) => (
          <StoreSection key={section.area} section={section} saved={store.saved} defaults={store.defaults} sentAt={store.pushedAt[section.area] ?? null} savedAt={store.savedAt[section.area] ?? null} timezone={timezone} />
        ))}
      </div>

      <SettingsCard id="status" title="What Google says" description="Read from Merchant Center each time this page loads." status={<RefreshStatusButton />}>
        <Suspense fallback={<GoogleStatusSkeleton />}>
          <GoogleStatus />
        </Suspense>
      </SettingsCard>

      <SettingsCard id="guide" title="Set up in Google" description="What only you can do in Google's own tools.">
        <div className="grid gap-6 md:grid-cols-2">
          <ol className="text-muted-foreground flex list-decimal flex-col gap-2 pl-5 text-sm">
            {SETUP.map((step) => (
              <li key={step.text}>
                {step.text}{" "}
                {step.help ? (
                  <a href={step.help} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4">
                    Google help
                  </a>
                ) : null}
              </li>
            ))}
          </ol>
          <dl className="flex flex-col gap-3 text-sm">
            {values.map((v) => (
              <div key={v.label} className="flex flex-col gap-1">
                <dt className="text-muted-foreground text-xs">{v.label}</dt>
                <dd className="break-all">{v.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </SettingsCard>
    </div>
  );
}
