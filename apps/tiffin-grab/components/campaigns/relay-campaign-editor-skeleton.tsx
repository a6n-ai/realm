import { Skeleton } from "@foundry/ui/skeleton";
import { RelayCampaignSkeleton } from "./relay-campaign-skeleton";

/** Same shape as the stepped editor: the three step names, the fields, the buttons. */
export function RelayCampaignEditorSkeleton() {
  return (
    <RelayCampaignSkeleton title="New campaign">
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
    </RelayCampaignSkeleton>
  );
}
