import { createFileRoute } from "@tanstack/react-router";
import { CalendarCheckIcon, CalendarOffIcon, CircleSlashIcon, HourglassIcon, UsersIcon } from "lucide-react";
import { BreadcrumbLabel } from "@/components/dashboard/app-breadcrumbs";
import { ClosedDaysTable, NeedsPlacingTable } from "@/app/(dashboard)/dashboard/settings/holidays/holidays-table";
import Loading from "@/app/(dashboard)/dashboard/settings/holidays/[id]/loading";
import { PageHeader, SectionCard, StatGrid, TonePill } from "@/components/ds";
import { humanDate } from "@/lib/deliveries/view";
import { formatEpoch } from "@/lib/format/datetime";
import { loadHoliday } from "../../../../lib/settings-misc.fns";

export const Route = createFileRoute("/dashboard/settings/holidays/$id")({
  loader: ({ params }) => loadHoliday({ data: params.id }),
  pendingComponent: Loading,
  component: Holiday,
});

function Holiday() {
  const { holiday, rows, stats, timezone, today, mine } = Route.useLoaderData();
  const when = holiday.date > today ? "Upcoming" : holiday.date === today ? "Today" : "Past";
  return (
    <div className="grid gap-6">
      <BreadcrumbLabel segment={holiday.publicId} label={`${holiday.name} · ${humanDate(holiday.date)}`} />
      <PageHeader
        icon={CalendarOffIcon}
        title={`${holiday.name} · ${humanDate(holiday.date)}`}
        subtitle={[
          holiday.organizationName,
          holiday.declaredBy ? `declared by ${holiday.declaredBy}` : "recorded by staff",
          holiday.notifiedAt ? `customers notified ${formatEpoch(holiday.notifiedAt, { mode: "date", timeZone: timezone })}` : "customers not notified",
        ].join(" · ")}
        actions={<TonePill tone={when === "Past" ? "neutral" : "brand"}>{when}</TonePill>}
      />
      <StatGrid
        cols={4}
        items={[
          { label: "Closed", value: stats.closed, icon: CalendarOffIcon, hint: `${stats.customers} ${stats.customers === 1 ? "customer" : "customers"}` },
          { label: "Placed", value: stats.placed, icon: CalendarCheckIcon, hint: "on another day" },
          { label: "Needs placing", value: stats.needsPlacing, icon: HourglassIcon, tone: stats.needsPlacing > 0 ? "bad" : "ok" },
          { label: "Dismissed", value: stats.dismissed, icon: CircleSlashIcon },
        ]}
      />
      <SectionCard title="What needs doing">
        {mine.length > 0 ? (
          <>
            <p className="text-muted-foreground mb-3 text-sm">
              These closed days have no other day yet. Place each one, or dismiss it if it should not be made up.
            </p>
            <NeedsPlacingTable rows={mine} today={today} />
          </>
        ) : (
          <p className="text-muted-foreground flex items-center gap-2 text-sm"><CalendarCheckIcon className="size-4" /> All placed. Nothing left to do for this holiday.</p>
        )}
      </SectionCard>
      <SectionCard title="Closed deliveries">
        <p className="text-muted-foreground mb-3 flex items-center gap-2 text-sm"><UsersIcon className="size-4" /> Every delivery this holiday closed, and where its tiffin went.</p>
        <ClosedDaysTable rows={rows} />
      </SectionCard>
    </div>
  );
}
