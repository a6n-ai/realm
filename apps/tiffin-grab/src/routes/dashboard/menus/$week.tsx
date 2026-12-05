import { addDaysIso } from "@foundry/commons/util/dates";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, CalendarIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/menus/[week]/loading";
import { MenuReminderButton } from "@/app/(dashboard)/dashboard/menus/[week]/menu-reminder-button";
import { MenuBuilder } from "@/app/(dashboard)/dashboard/menus/menu-builder";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { formatDateOnly } from "@/lib/format/datetime";
import { loadMenuWeek } from "../../../lib/menus.fns";

export const Route = createFileRoute("/dashboard/menus/$week")({
  loader: ({ params }) => loadMenuWeek({ data: params.week }),
  pendingComponent: Loading,
  component: function MenuWeek() {
    const { weekStart, status, days, builder } = Route.useLoaderData();
    const range = `${formatDateOnly(weekStart, { mode: "short" })} – ${formatDateOnly(addDaysIso(weekStart, 6), { mode: "short" })}`;
    return (
      <PageShell>
        <PageHeader
          icon={CalendarIcon}
          title="Weekly Menu"
          actions={
            <Link to="/dashboard/menus" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
              <ArrowLeft className="size-4" />
              All menus
            </Link>
          }
        />
        {builder ? (
          <SectionCard title={range} action={status === "released" ? <MenuReminderButton weekId={builder.week.id} /> : undefined}>
            {builder.dishes.length === 0 && <p className="mb-3 text-sm text-muted-foreground">No active dishes yet — add dishes in the Catalog before building a menu.</p>}
            <MenuBuilder key={builder.week.id} {...builder} />
          </SectionCard>
        ) : (
          <SectionCard title={range} subtitle={`${status === "released" ? "Released" : "Not released"} · read only`}>
            <ul className="divide-y rounded-xl border">
              {days!.map(({ day, names }) => (
                <li key={day} className="flex gap-4 px-4 py-3 text-sm">
                  <span className="w-24 shrink-0 font-medium capitalize">{day}</span>
                  <span className="text-muted-foreground">{names.length ? names.join(", ") : "Nothing planned"}</span>
                </li>
              ))}
            </ul>
          </SectionCard>
        )}
      </PageShell>
    );
  },
});
