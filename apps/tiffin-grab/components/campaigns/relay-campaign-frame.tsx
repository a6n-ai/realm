"use client";

import type { ReactNode } from "react";
import { SectionCard } from "@/components/ds";
import { relayPath } from "@/lib/relay/embed-paths";
import { siteOfBrand } from "@/lib/relay/embed-flag";
import Link from "@/lib/web/link";
import type { Brand } from "@/src/lib/relay-embed.fns";
import { BackToCampaigns } from "./back-to-campaigns";

/** A campaign's own page: the way back to the list above a card holding the screen. */
export function RelayCampaignFrame({ brand, title, children }: { brand: Brand; title: string; children: ReactNode }) {
  return (
    <div className="space-y-6 pb-24">
      <BackToCampaigns href={relayPath(brand, { kind: "list" })} />
      <SectionCard title={title}>{children}</SectionCard>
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
