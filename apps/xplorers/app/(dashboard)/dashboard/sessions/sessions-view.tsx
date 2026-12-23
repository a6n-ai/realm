import Link from "next/link";
import { CalendarDaysIcon, CalendarPlusIcon, ListIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { SessionsCalendar } from "@/components/calendar/sessions-calendar";
import type { sessionsPageData } from "@/lib/studio/sessions.page-data";
import { CalendarEmpty } from "./calendar-states";
import { CopyWeekButton } from "./copy-week-button";
import { SessionsTable } from "./sessions-table";

export function SessionsView(data: Awaited<ReturnType<typeof sessionsPageData>>) {
  const { view, canCreate } = data;
  return (
    <PageShell>
      <PageHeader
        icon={CalendarDaysIcon}
        title="Sessions"
        subtitle="One day on the calendar. Pick a class, put it on a date. Ended days stay here."
        actions={
          <div className="flex items-center gap-2">
            <div className="bg-muted flex rounded-lg p-0.5">
              <Button size="sm" variant={view === "calendar" ? "default" : "ghost"} render={<Link href="/dashboard/sessions" />}>
                <CalendarDaysIcon />
                Calendar
              </Button>
              <Button size="sm" variant={view === "list" ? "default" : "ghost"} render={<Link href="/dashboard/sessions?view=list" />}>
                <ListIcon />
                List
              </Button>
            </div>
            {canCreate ? (
              <Button size="sm" render={<Link href="/dashboard/sessions/new" />}>
                <CalendarPlusIcon />
                New session
              </Button>
            ) : null}
          </div>
        }
      />
      {data.view === "calendar" ? (
        <SectionCard title="Calendar">
          {data.sessions.length === 0 && canCreate ? <CalendarEmpty /> : null}
          <SessionsCalendar
            sessions={data.sessions}
            defaultView={data.calendarView}
            defaultDate={data.date}
            timeZone={data.timeZone}
            from={data.from}
            to={data.to}
            canCreate={canCreate}
            toolbar={data.copyWeek ? <CopyWeekButton key="copy-week" {...data.copyWeek} /> : undefined}
          />
        </SectionCard>
      ) : (
        <SectionCard title="All sessions">
          <SessionsTable spec={data.spec} rows={data.rows} sort={data.sort} total={data.total} page={data.page} size={data.size} canWrite={data.canWrite} />
        </SectionCard>
      )}
    </PageShell>
  );
}
