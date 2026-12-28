"use client";

import type { SegmentSummary } from "@relay/sdk";
import { CampaignEditor } from "@relay/ui";
import type { TemplateChoice } from "@foundry/editor/protocol";
import type { RelayCampaign, RelayCampaignDesign, RelayCampaignFooter } from "@/lib/relay/client";
import { siteOfBrand } from "@/lib/relay/embed-flag";
import type { AudienceOptions } from "@/lib/relay/audience-options.d1";
import { relayPath } from "@/lib/relay/embed-paths";
import { useRouter } from "@/lib/web/navigation";
import { countRelayAudience, createRelayCampaign, runRelayCampaign, updateRelayCampaign, type Brand } from "@/src/lib/relay-embed.fns";
import { audienceSlot } from "./audience-fields";
import { designSlot } from "./campaign-design";

const count = (value: string) => countRelayAudience({ data: { value } });

/** Relay's campaign flow, saving and sending through the server: a new campaign is created, then the rest is sent as one update. */
export function RelayCampaignEditor({ brand, campaign, lists, audiences, senders, footer, design, templates }: { brand: Brand; campaign?: RelayCampaign; lists: SegmentSummary[]; audiences: AudienceOptions; senders: string[]; footer?: RelayCampaignFooter; design: RelayCampaignDesign; templates: TemplateChoice[] }) {
  const router = useRouter();
  const site = siteOfBrand(brand);
  return (
    <CampaignEditor
      {...(campaign ? { campaign } : {})}
      segments={lists}
      senders={senders}
      footer={footer}
      design={designSlot(site, design, templates)}
      audience={audienceSlot(audiences, count)}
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
