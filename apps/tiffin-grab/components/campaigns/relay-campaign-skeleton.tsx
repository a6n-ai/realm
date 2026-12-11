import { Skeleton } from "@foundry/ui/skeleton";
import { SectionCard } from "@/components/ds";
import { BackToCampaigns } from "./back-to-campaigns";

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div aria-busy="true" className="space-y-6">
      <BackToCampaigns href="/dashboard/notifications/campaigns" />
      <SectionCard title={title}>{children}</SectionCard>
    </div>
  );
}

/** Same shape as the Relay detail screen: title row, summary rows, five counters, the email. */
export function RelayCampaignDetailSkeleton() {
  return (
    <Frame title="Campaign">
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-5 w-16" />
          <div className="ml-auto flex gap-2">
            <Skeleton className="h-9 w-20" />
            <Skeleton className="h-9 w-24" />
          </div>
        </div>
        <div className="grid gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-4 w-full max-w-md" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    </Frame>
  );
}

/** Same shape as the stepped editor: the three step names, the fields, the buttons. */
export function RelayCampaignEditorSkeleton() {
  return (
    <Frame title="New campaign">
      <div className="grid gap-6">
        <div className="flex gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-6 w-28" />
          ))}
        </div>
        <div className="grid gap-4">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="grid gap-1.5">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-9 w-full" />
            </div>
          ))}
          <Skeleton className="h-[420px] w-full" />
        </div>
        <div className="flex justify-end gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>
    </Frame>
  );
}
