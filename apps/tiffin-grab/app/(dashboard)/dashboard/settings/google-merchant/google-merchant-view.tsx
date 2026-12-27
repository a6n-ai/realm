import Link from "@/lib/web/link";
import type { ReactNode } from "react";
import { StoreIcon } from "lucide-react";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { PageHeader } from "@/components/ds";
import { AdminNotice } from "@/components/ds/admin-notice";
import type { googleMerchantPageDataD1 } from "@/lib/google/merchant/settings.page-data.d1";
import { GOOGLE_SETTINGS_HREF } from "@/lib/google/plugin";
import { DisconnectButton, MerchantConnectForm, RefreshStatusButton, SyncPanel } from "./merchant-forms";
import { MerchantProductsTable } from "./merchant-products";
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

/** `status` is what Google says, which each app streams in its own way. */
export function GoogleMerchantView({ setup, installed, googleReady, live, mocked, connected, accountId, listed, lastSync, lastError, syncLog, syncStartedAt, timezone, rows, store, values, status }: Awaited<ReturnType<ReturnType<typeof googleMerchantPageDataD1>>> & { status: ReactNode }) {
  const withPhotos = rows.filter((r) => r.imageUrl).length;
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <PageHeader icon={StoreIcon} title="Google Merchant Center" subtitle="List your meal sizes on Google." />
      <NextStep {...setup} />
      {!installed ? (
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
      {lastError ? (
        <AdminNotice tone="danger" title="The last sync failed">
          Google answered: {lastError}
        </AdminNotice>
      ) : null}

      <SettingsCard
        id="account"
        title="Account"
        description="The Merchant Center account your listings go to."
        status={connected ? <Badge variant="success">Connected</Badge> : <Badge variant="warning">Not connected</Badge>}
        hint="Connects with the service account saved under Settings, Google."
        action={accountId ? <DisconnectButton /> : null}
      >
        <MerchantConnectForm accountId={accountId ?? ""} disabled={!installed || !googleReady || !live} />
      </SettingsCard>

      <SettingsCard
        id="sync"
        title="Sync"
        description="Listings sync once a day on their own. Send them now, or send the store's business info saved below."
        status={lastSync ? <Badge variant="outline">{listed} listed, {lastSync}</Badge> : <Badge variant="warning">Never synced</Badge>}
      >
        <SyncPanel disabled={!connected || !googleReady || !live} log={syncLog} startedAt={syncStartedAt} timezone={timezone} />
      </SettingsCard>

      <SettingsCard
        id="listings"
        title="Listings"
        description="One listing per meal size, at its per-tiffin price. The photo comes from the meal size. A size without one is listed without it until you add it. Changes apply at the next sync."
        status={<Badge variant={withPhotos === rows.length && rows.length > 0 ? "success" : "warning"}>{withPhotos} of {rows.length} with photos</Badge>}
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
        {status}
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
