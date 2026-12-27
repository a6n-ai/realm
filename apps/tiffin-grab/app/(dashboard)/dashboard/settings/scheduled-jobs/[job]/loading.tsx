import { useParams } from "@tanstack/react-router";
import { ClockIcon } from "lucide-react";
import { Skeleton } from "@foundry/ui/skeleton";
import { SectionCard, PageHeader } from "@/components/ds";
import { CRON_JOBS } from "@/lib/cron/jobs";
import { RunsTableSkeleton } from "./runs-table";

export default function Loading() {
  const { job: key } = useParams({ strict: false }) as { job?: string };
  const job = CRON_JOBS.find((j) => j.key === key);
  return (
    <div aria-busy="true" className="grid gap-6">
      <PageHeader icon={ClockIcon} title={job?.name ?? "Scheduled job"} subtitle={job?.description} />
      <SectionCard title="Overview">
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          {["Schedule", "Next run", "Last run"].map((label) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd>
                <Skeleton className="mt-1 h-5 w-32" />
              </dd>
            </div>
          ))}
        </dl>
      </SectionCard>
      <SectionCard title="Run history">
        <RunsTableSkeleton />
      </SectionCard>
    </div>
  );
}
