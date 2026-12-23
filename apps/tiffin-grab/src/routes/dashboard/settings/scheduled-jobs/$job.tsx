import { createFileRoute } from "@tanstack/react-router";
import { ClockIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/settings/scheduled-jobs/[job]/loading";
import { RunsTable } from "@/app/(dashboard)/dashboard/settings/scheduled-jobs/[job]/runs-table";
import { RunNowButton } from "@/app/(dashboard)/dashboard/settings/scheduled-jobs/run-now-button";
import { RunStatus, scheduleLabel } from "@/app/(dashboard)/dashboard/settings/scheduled-jobs/run-parts";
import { PageHeader, SectionCard } from "@/components/ds";
import { CRON_JOBS } from "@/lib/cron/jobs";
import { formatEpoch } from "@/lib/format/datetime";
import { loadScheduledJob } from "../../../../lib/settings-logs.fns";

export const Route = createFileRoute("/dashboard/settings/scheduled-jobs/$job")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ params, deps }) => loadScheduledJob({ data: { job: params.job, search: deps.search } }),
  pendingComponent: Loading,
  component: ScheduledJob,
});

function ScheduledJob() {
  const data = Route.useLoaderData();
  const job = CRON_JOBS.find((j) => j.key === data.key)!;
  const { timezone, now, next, last } = data;
  return (
    <div className="grid gap-6">
      <PageHeader icon={ClockIcon} title={job.name} subtitle={job.description} />
      <SectionCard title="Overview" action={job.runnable ? <RunNowButton job={job.key} inputs={job.inputs} /> : undefined}>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Schedule</dt>
            <dd>{scheduleLabel(job, timezone, now)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Next run</dt>
            <dd className="tabular-nums">{next ? formatEpoch(next, { mode: "datetime", timeZone: timezone }) : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last run</dt>
            <dd>{last ? <RunStatus run={last} /> : <span className="text-muted-foreground">Never recorded</span>}</dd>
          </div>
        </dl>
      </SectionCard>
      <SectionCard title="Run history">
        <RunsTable rows={data.rows} total={data.total} page={data.page} size={data.size} />
      </SectionCard>
    </div>
  );
}
