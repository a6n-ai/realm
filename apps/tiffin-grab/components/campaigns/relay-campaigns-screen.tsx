"use client";

import { SectionCard } from "@/components/ds";
import { BackToCampaigns } from "./back-to-campaigns";
import { SitePicker } from "@/app/(dashboard)/dashboard/settings/_components/site-picker";
import { relayPath } from "@/lib/relay/embed-paths";
import { siteOfBrand } from "@/lib/relay/embed-flag";
import { useRouter } from "@/lib/web/navigation";
import Link from "@/lib/web/link";
import { mintRelayToken, type Brand, type MintResult } from "@/src/lib/relay-embed.fns";
import { RelayCampaigns, type RelayScreen } from "./relay-campaigns";

const mint = (brand: Brand) => mintRelayToken({ data: { brand } });

const TITLES = { list: "Campaigns", view: "Campaign", form: "Campaign" } as const;

/** The campaigns routes' Relay branch: brand picker, the Relay screen, and the way back to campaigns made before the move. */
export function RelayCampaignsScreen({ brand, screen, initial }: { brand: Brand; screen: RelayScreen; initial?: MintResult }) {
  const router = useRouter();
  const list = screen.kind === "list";
  return (
    <div className="space-y-6">
      {list ? <SitePicker site={siteOfBrand(brand)} href="/dashboard/notifications/campaigns" /> : <BackToCampaigns href={relayPath(brand, { kind: "list" })} />}
      <SectionCard
        title={screen.kind === "form" ? (screen.id ? "Edit campaign" : "New campaign") : TITLES[screen.kind]}
        subtitle={list ? "Marketing sends. Every message carries an unsubscribe link and the sender's postal address." : undefined}
      >
        <RelayCampaigns brand={brand} screen={screen} mint={mint} initial={initial} onNavigate={(to) => router.push(relayPath(brand, to))} />
      </SectionCard>
      {list ? <EarlierCampaignsLink brand={brand} /> : null}
    </div>
  );
}

export function EarlierCampaignsLink({ brand }: { brand: Brand }) {
  const earlier = `/dashboard/notifications/campaigns?legacy=1${brand === "health" ? `&site=${siteOfBrand(brand)}` : ""}`;
  return (
    <p className="text-sm text-muted-foreground">
      Campaigns sent before the move to Relay stay readable.{" "}
      <Link href={earlier} className="font-medium text-foreground underline-offset-4 hover:underline">
        View earlier campaigns
      </Link>
    </p>
  );
}
