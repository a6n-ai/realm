import { createFileRoute } from "@tanstack/react-router";
import { AlarmClockIcon } from "lucide-react";
import { CutoffChangesCard } from "@/app/(dashboard)/dashboard/settings/cutoff/cutoff-changes-card";
import { CutoffNow } from "@/app/(dashboard)/dashboard/settings/cutoff/cutoff-now";
import Loading from "@/app/(dashboard)/dashboard/settings/cutoff/loading";
import { PageHeader } from "@/components/ds";
import { loadCutoffSettings } from "../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/cutoff")({
  loader: () => loadCutoffSettings(),
  pendingComponent: Loading,
  component: function Cutoff() {
    const { cutoffHour, ...changes } = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        <PageHeader icon={AlarmClockIcon} title="Cutoff" />
        <CutoffNow hour={cutoffHour} />
        <CutoffChangesCard {...changes} />
      </div>
    );
  },
});
