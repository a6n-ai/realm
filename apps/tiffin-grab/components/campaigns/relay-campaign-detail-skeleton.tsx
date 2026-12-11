import { Skeleton } from "@foundry/ui/skeleton";
import { RelayCampaignSkeleton } from "./relay-campaign-skeleton";

/** Same shape as the Relay detail screen: title row, summary rows, five counters, the email. */
export function RelayCampaignDetailSkeleton() {
  return (
    <RelayCampaignSkeleton title="Campaign">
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
    </RelayCampaignSkeleton>
  );
}
