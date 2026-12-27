import { createFileRoute } from "@tanstack/react-router";
import { TruckIcon } from "lucide-react";
import { DayHeader } from "@/app/(dashboard)/dashboard/dispatch/day-header";
import { DispatchExportButton } from "@/app/(dashboard)/dashboard/dispatch/dispatch-export-button";
import { DispatchView } from "@/app/(dashboard)/dashboard/dispatch/dispatch-view";
import { DriverRoster } from "@/app/(dashboard)/dashboard/dispatch/driver-roster";
import Loading from "@/app/(dashboard)/dashboard/dispatch/drivers/loading";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { LoadFailed } from "@foundry/ui/load-failed";
import { DriversFailed } from "../../../components/drivers-failed";
import { loadDispatchDrivers } from "../../../lib/dispatch.fns";

export const Route = createFileRoute("/dashboard/dispatch/drivers")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ date: search.date }),
  preload: false,
  loader: ({ deps }) => loadDispatchDrivers({ data: deps }),
  pendingComponent: Loading,
  errorComponent: DriversFailed,
  component: function Drivers() {
    const data = Route.useLoaderData();
    const { date, today } = data;
    return (
      <PageShell>
        <PageHeader icon={TruckIcon} title="Dispatch" subtitle="Today's routes and driver assignments." />
        {data.state === "unavailable" ? (
          <>
            <DayHeader date={date} today={today} basePath="/dashboard/dispatch/drivers" />
            <SectionCard title="Dispatch data unavailable">
              <LoadFailed message={data.message} />
            </SectionCard>
          </>
        ) : (
          <>
            <DayHeader date={date} today={today} basePath="/dashboard/dispatch/drivers" actions={<DispatchExportButton dateIso={date} rows={data.rows} />} />
            <DriverRoster drivers={data.drivers} rows={data.rows} />
            <SectionCard title="Assign drivers">
              <DispatchView date={date} rows={data.rows} drivers={data.drivers} />
            </SectionCard>
          </>
        )}
      </PageShell>
    );
  },
});
