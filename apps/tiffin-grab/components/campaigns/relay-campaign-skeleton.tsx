import { SectionCard } from "@/components/ds";
import { BackToCampaigns } from "./back-to-campaigns";

/** The frame every campaign page shares: the way back above a card. */
export function RelayCampaignSkeleton({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div aria-busy="true" className="space-y-6">
      <BackToCampaigns href="/dashboard/notifications/campaigns" />
      <SectionCard title={title}>{children}</SectionCard>
    </div>
  );
}
