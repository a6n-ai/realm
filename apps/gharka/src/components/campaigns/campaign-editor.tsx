import { type Campaign, type SegmentSummary } from "@relay/sdk";
import { CampaignEditor as RelayCampaignEditor } from "@relay/ui";
import { useRouter } from "@tanstack/react-router";
import { createCampaignFn, updateCampaignFn } from "../../lib/campaigns/campaigns.fns";
import { refusalText } from "./refusal-text";
import { audienceSlot } from "./audience-fields";

/** Relay's campaign form, saving through the server: a new campaign is created, then the rest is sent as one update. */
export function CampaignEditor({ campaign, lists }: { campaign?: Campaign; lists: SegmentSummary[] }) {
  const router = useRouter();
  return (
    <RelayCampaignEditor
      {...(campaign ? { campaign } : {})}
      segments={lists}
      audience={audienceSlot}
      onDone={(id) => void router.navigate({ to: "/app/staff/campaigns/$id", params: { id } })}
      writes={{
        create: async ({ name }) => {
          const made = await createCampaignFn({ data: { name } });
          if (!made.ok) throw new Error(refusalText(made));
          return { id: made.id };
        },
        update: async (id, patch) => {
          const saved = await updateCampaignFn({ data: { id, patch } });
          if (!saved.ok) throw new Error(refusalText(saved));
        },
      }}
    />
  );
}
