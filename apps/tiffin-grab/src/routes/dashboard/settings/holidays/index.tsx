import { createFileRoute } from "@tanstack/react-router";
import { HolidayDialog } from "@/app/(dashboard)/dashboard/settings/holidays/holiday-dialog";
import { HolidaysChrome } from "@/app/(dashboard)/dashboard/settings/holidays/holidays-chrome";
import { HolidaysTable, NeedsPlacingTable } from "@/app/(dashboard)/dashboard/settings/holidays/holidays-table";
import Loading from "@/app/(dashboard)/dashboard/settings/holidays/(index)/loading";
import { SectionCard } from "@/components/ds";
import { loadHolidays } from "../../../../lib/settings-misc.fns";

export const Route = createFileRoute("/dashboard/settings/holidays/")({
  loader: () => loadHolidays(),
  pendingComponent: Loading,
  component: Holidays,
});

function Holidays() {
  const { today, organizations, waiting, rows } = Route.useLoaderData();
  return (
    <HolidaysChrome
      actions={<HolidayDialog today={today} organizations={organizations} />}
      needsPlacing={
        waiting.length > 0 && (
          <SectionCard title="Needs placing">
            <p className="text-muted-foreground mb-3 text-sm">
              These closed days have no extra day yet. Pick the first day and the tiffins go on that plan&apos;s next free delivery days.
            </p>
            <NeedsPlacingTable rows={waiting} today={today} />
          </SectionCard>
        )
      }
      list={
        <HolidaysTable rows={rows} today={today} />
      }
    />
  );
}
