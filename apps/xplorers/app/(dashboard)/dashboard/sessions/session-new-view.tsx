import Link from "next/link";
import { CalendarDaysIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import type { newSessionPageData } from "@/lib/studio/sessions.page-data";
import { ScheduleSessionForm } from "./schedule-form";

export function SessionNewView({ classes, defaultClassId, defaultDate }: Awaited<ReturnType<typeof newSessionPageData>>) {
  return (
    <PageShell>
      <PageHeader icon={CalendarDaysIcon} title="New session" subtitle="Pick a class and a day. The clock and capacity come from the class." />
      <SectionCard title="Session">
        {classes.length === 0 ? (
          <div className="grid gap-3">
            <p className="text-muted-foreground text-sm">Create a class first, then put it on a day.</p>
            <Button size="sm" className="w-fit" render={<Link href="/dashboard/classes/new" />}>New class</Button>
          </div>
        ) : (
          <ScheduleSessionForm defaultClassId={defaultClassId} defaultDate={defaultDate} classes={classes} />
        )}
      </SectionCard>
    </PageShell>
  );
}
