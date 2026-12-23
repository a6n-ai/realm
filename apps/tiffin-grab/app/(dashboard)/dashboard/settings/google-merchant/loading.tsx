import { StoreIcon } from "lucide-react";
import { Skeleton } from "@foundry/ui/skeleton";
import { SectionCard } from "@/components/ds";
import { FieldsSkeleton, SettingsPageFrame } from "../_skeletons";

export default function Loading() {
  return (
    <SettingsPageFrame icon={StoreIcon} title="Google Merchant Center" subtitle="List your meal sizes on Google.">
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Account" subtitle="Where products are listed.">
          <FieldsSkeleton />
        </SectionCard>
        <SectionCard title="Sync" subtitle="Runs once a day with the public page refresh.">
          <Skeleton className="h-9 w-28" />
        </SectionCard>
      </div>
      <SectionCard title="Products">
        <Skeleton className="h-48 w-full" />
      </SectionCard>
      <SectionCard title="What Google says" subtitle="Read from Merchant Center each time this page loads.">
        <Skeleton className="h-40 w-full" />
      </SectionCard>
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Set up in Google">
          <Skeleton className="h-40 w-full" />
        </SectionCard>
        <SectionCard title="Values to enter in Merchant Center">
          <Skeleton className="h-40 w-full" />
        </SectionCard>
      </div>
    </SettingsPageFrame>
  );
}
