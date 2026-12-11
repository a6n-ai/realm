"use client";

import type { ListSummary } from "@relay/sdk";
import { CampaignEditor } from "@relay/ui";
import type { RelayCampaign } from "@/lib/relay/client";
import { siteOfBrand } from "@/lib/relay/embed-flag";
import { relayPath } from "@/lib/relay/embed-paths";
import { useRouter } from "@/lib/web/navigation";
import { createRelayCampaign, runRelayCampaign, updateRelayCampaign, type Brand } from "@/src/lib/relay-embed.fns";
import { audienceSlot } from "./audience-fields";

/** Relay's campaign flow, saving and sending through the server: a new campaign is created, then the rest is sent as one update. */
export function RelayCampaignEditor({ brand, campaign, lists }: { brand: Brand; campaign?: RelayCampaign; lists: ListSummary[] }) {
  const router = useRouter();
  const site = siteOfBrand(brand);
  return (
    <CampaignEditor
      {...(campaign ? { campaign } : {})}
      lists={lists}
      audience={audienceSlot}
      onDone={(id) => router.push(relayPath(brand, { kind: "view", id }))}
      run={async (what, id) => {
        const done = await runRelayCampaign({ data: { site, id, run: what } });
        if (!done.ok) throw new Error(done.message);
      }}
      writes={{
        create: async ({ name }) => {
          const made = await createRelayCampaign({ data: { site, name } });
          if (!made.ok) throw new Error(made.message);
          return { id: made.id };
        },
        update: async (id, patch) => {
          const saved = await updateRelayCampaign({ data: { site, id, patch } });
          if (!saved.ok) throw new Error(saved.message);
        },
      }}
    />
  );
}
