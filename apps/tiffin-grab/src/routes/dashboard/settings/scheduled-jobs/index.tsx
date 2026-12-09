import { createFileRoute } from "@tanstack/react-router";
import { ChevronRightIcon, ClockIcon } from "lucide-react";
import Link from "@/lib/web/link";
import Loading from "@/app/(dashboard)/dashboard/settings/scheduled-jobs/(index)/loading";
import { RunStatus, scheduleLabel } from "@/app/(dashboard)/dashboard/settings/scheduled-jobs/run-parts";
import { PageHeader } from "@/components/ds";
import { CRON_JOBS } from "@/lib/cron/jobs";
import { formatEpoch } from "@/lib/format/datetime";
import { loadScheduledJobs } from "../../../../lib/settings-logs.fns";

export const Route = createFileRoute("/dashboard/settings/scheduled-jobs/")({
  loader: () => loadScheduledJobs(),
  pendingComponent: Loading,
  component: ScheduledJobs,
});

function ScheduledJobs() {
  const data = Route.useLoaderData();
  const { timezone, now } = data;
  return (
    <div className="grid gap-6">
      <PageHeader icon={ClockIcon} title="Scheduled jobs" subtitle="What runs on its own or by hand. Open a job to run it and see its history." />
      <ul className="bg-card divide-y rounded-xl border">
        {CRON_JOBS.map((job) => {
          const last = data.last[job.key];
          return (
            <li key={job.key}>
              <Link
                href={`/dashboard/settings/scheduled-jobs/${job.key}`}
                className="hover:bg-muted/50 flex items-center gap-4 px-4 py-3 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{job.name}</p>
                  <p className="text-muted-foreground text-sm">{scheduleLabel(job, timezone, now)}</p>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  {last ? (
                    <>
                      <span className="text-muted-foreground hidden tabular-nums sm:inline">
                        {formatEpoch(last.startedAt, { mode: "datetime", timeZone: timezone })}
                      </span>
                      <RunStatus run={last} />
                    </>
                  ) : (
                    <span className="text-muted-foreground">Never run</span>
                  )}
                </div>
                <ChevronRightIcon className="text-muted-foreground size-4 shrink-0" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
