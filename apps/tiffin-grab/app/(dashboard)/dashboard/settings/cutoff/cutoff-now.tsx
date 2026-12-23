import { Skeleton } from "@foundry/ui/skeleton";
import { SectionCard } from "@/components/ds";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";

const TITLE = "Cutoff now";
const SUBTITLE = "Tomorrow's orders lock today at this time. Use Change cutoff to move it.";

export function CutoffNow({ hour }: { hour: number }) {
  return (
    <SectionCard title={TITLE} subtitle={SUBTITLE}>
      <p className="text-2xl font-semibold tabular-nums">{cutoffTime(hour)}</p>
    </SectionCard>
  );
}

export function CutoffNowSkeleton() {
  return (
    <SectionCard title={TITLE} subtitle={SUBTITLE}>
      <Skeleton className="h-8 w-28" />
    </SectionCard>
  );
}
