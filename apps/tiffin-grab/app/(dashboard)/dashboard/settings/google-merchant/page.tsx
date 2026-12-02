import Link from "next/link";
import { Suspense } from "react";
import { StoreIcon } from "lucide-react";
import { formatMoney } from "@foundry/commons";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { PageHeader, SectionCard } from "@/components/ds";
import { AdminNotice } from "@/components/ds/admin-notice";
import { requirePagePermission } from "@/lib/auth/guards";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { googleConnection } from "@/lib/google/config";
import { googleMerchant, merchantDeps } from "@/lib/google/merchant/config";
import { loadDetails, loadImages } from "@/lib/google/merchant/details-store";
import { loadStore } from "@/lib/google/merchant/store-config";
import { buildProducts, deliveryCharge, listedSizes } from "@/lib/google/merchant/products";
import { publicOrigin } from "@/lib/routing/apex";
import { GOOGLE_SETTINGS_HREF } from "@/lib/google/plugin";
import { getAppSettings } from "@/lib/settings";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { GoogleStatus, GoogleStatusSkeleton } from "./google-status";
import { DisconnectButton, MerchantConnectForm, RefreshStatusButton, SyncPanel } from "./merchant-forms";
import { MerchantProductsTable, type ProductRow } from "./merchant-products";
import { MerchantStoreForm } from "./merchant-store-form";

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

  return (
    <div className="grid gap-6">
      <PageHeader icon={StoreIcon} title="Google Merchant Center" subtitle="List your meal sizes on Google." />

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

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard
          title="Account"
          subtitle="Where products are listed."
          action={connected ? <Badge variant="success">Connected</Badge> : <Badge variant="warning">Not connected</Badge>}
        >
          <div className="flex flex-col gap-4">
            <MerchantConnectForm accountId={cfg.accountId ?? ""} disabled={!cfg.installed || !googleReady || !live} />
            {cfg.accountId ? <DisconnectButton /> : null}
          </div>
        </SectionCard>

        <SectionCard title="Sync" subtitle="Runs once a day with the public page refresh.">
          <div className="flex flex-col gap-4">
            <p className="text-muted-foreground text-sm">
              {cfg.lastSyncAt
                ? `${cfg.pushed.length} listed, last synced ${new Date(cfg.lastSyncAt).toLocaleString("en-CA", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" })}`
                : "Nothing has been synced yet."}
            </p>
            <SyncPanel disabled={!connected || !googleReady || !live} log={cfg.syncLog} startedAt={cfg.syncStartedAt} timezone={timezone} />
          </div>
        </SectionCard>
      </div>

      <SectionCard title="Products" subtitle="One listing per meal size, at its per-tiffin price. A size without an image is listed without one until you upload it. Changes apply at the next sync.">
        <MerchantProductsTable rows={rows} />
      </SectionCard>

      <SectionCard title="Store settings" subtitle="Website, return policy, customer service and delivery. Change them here and send them to Merchant Center.">
        <MerchantStoreForm saved={store.saved} defaults={store.defaults} pushedAt={store.pushedAt} canPush={connected && googleReady && live} timezone={timezone} />
      </SectionCard>

      <SectionCard title="What Google says" subtitle="Read from Merchant Center each time this page loads." action={<RefreshStatusButton />}>
        <Suspense fallback={<GoogleStatusSkeleton />}>
          <GoogleStatus />
        </Suspense>
      </SectionCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Set up in Google">
          <ol className="text-muted-foreground flex list-decimal flex-col gap-2 pl-5 text-sm">
            {SETUP.map((step) => (
              <li key={step.text}>
                {step.text}{" "}
                {step.help ? (
                  <a href={step.help} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                    Google help
                  </a>
                ) : null}
              </li>
            ))}
          </ol>
        </SectionCard>

        <SectionCard title="Enter these by hand" subtitle="Google does not take these through the API.">
          <dl className="flex flex-col gap-3 text-sm">
            {values.map((v) => (
              <div key={v.label} className="flex flex-col gap-1">
                <dt className="text-muted-foreground text-xs">{v.label}</dt>
                <dd className="break-all">{v.value}</dd>
              </div>
            ))}
          </dl>
        </SectionCard>
      </div>
    </div>
  );
}
