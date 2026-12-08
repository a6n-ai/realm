import { Fragment } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CircleAlertIcon, CircleCheckIcon, EraserIcon, RouteIcon, TagIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/dispatch/(index)/loading";
import { DayActions } from "@/app/(dashboard)/dashboard/dispatch/day-actions";
import { DayHeader } from "@/app/(dashboard)/dashboard/dispatch/day-header";
import { DispatchChrome } from "@/app/(dashboard)/dashboard/dispatch/dispatch-chrome";
import { DispatchExportButton } from "@/app/(dashboard)/dashboard/dispatch/dispatch-export-button";
import { LedgerTable } from "@/app/(dashboard)/dashboard/dispatch/ledger-table";
import { HolidayBanner } from "@/components/dashboard/holiday-banner";
import { StatCards } from "@/components/dashboard/stat-cards";
import { SectionCard } from "@/components/ds";
import { loadDispatchDay } from "../../../lib/dispatch.fns";

export const Route = createFileRoute("/dashboard/dispatch/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  // ?view= filters rows already loaded.
  loaderDeps: ({ search }) => ({ date: search.date }),
  loader: ({ deps }) => loadDispatchDay({ data: deps }),
  pendingComponent: Loading,
  component: function Dispatch() {
    const day = Route.useLoaderData();
    return (
      <DispatchChrome>
        <Fragment key={day.date}>
          <Day day={day} />
        </Fragment>
      </DispatchChrome>
    );
  },
});

function Day({ day }: { day: Awaited<ReturnType<typeof loadDispatchDay>> }) {
  const { date, today, closed } = day;
  if (day.state === "unconfigured") {
    return (
      <>
        <HolidayBanner closed={closed} />
        <SectionCard title="Not configured">
          <p className="text-muted-foreground text-sm">
            Set <code>OPTIMOROUTE_API_KEY</code> in the server environment to enable route sync.
            The key is read server-side only — it is never stored in the database and never
            reaches the browser.
          </p>
        </SectionCard>
      </>
    );
  }
  if (day.state === "unreachable") {
    return (
      <>
        <HolidayBanner closed={closed} />
        <DayHeader date={date} today={today} basePath="/dashboard/dispatch" />
        <SectionCard title="OptimoRoute unreachable">
          <p className="text-sm">{day.message}</p>
        </SectionCard>
      </>
    );
  }

  const { ledger, exportRows } = day;
  const unassigned = ledger.rows
    .filter((r) => r.onLabels && r.deliveryPublicId && (r.action === "send" || (r.group === "needs_action" && !r.driver)))
    .map((r) => r.deliveryPublicId!);
  // Off-label rows (e.g. held after a failed delivery) are in the ledger counts but not in Labels,
  // so the three terms that sum to Labels are counted from on-label rows only.
  const onLabels = ledger.rows.filter((r) => r.onLabels);
  const n = (g: string) => onLabels.filter((r) => r.group === g).length;
  // Scheduled rows merged into another trip are on the labels but grouped not_today (or cleanup
  // while their stop is still on OptimoRoute).
  const merged = n("not_today") + n("cleanup");
  // Stops, not tiffins: a Friday trip carrying Sat/Sun is one stop with several labels.
  const tiffins = onLabels.filter((r) => r.group !== "not_today" && r.group !== "cleanup").reduce((t, r) => t + (r.tiffinUnits ?? 0), 0);
  const c = ledger.counts;
  const view = `/dashboard/dispatch?date=${date}&view=`;

  return (
    <>
      <HolidayBanner closed={closed} />
      <DayHeader date={date} today={today} basePath="/dashboard/dispatch" actions={<DispatchExportButton dateIso={date} rows={exportRows} />} />
      <StatCards
        items={[
          { icon: TagIcon, label: "Labels", value: ledger.labelsCount, hint: `${tiffins} tiffins${merged > 0 ? ` · ${merged} merged elsewhere` : ""}` },
          { icon: RouteIcon, label: "On route", value: n("on_route"), hint: "on OptimoRoute, not done", href: `${view}on_route` },
          { icon: CircleCheckIcon, label: "Done", value: n("done"), hint: "delivered", href: `${view}done` },
          { icon: CircleAlertIcon, label: "Needs action", value: n("needs_action"), tone: n("needs_action") > 0 ? "bad" : undefined, hint: "not on a route yet", href: `${view}needs_action` },
          { icon: EraserIcon, label: "Clean up", value: c.cleanup, tone: c.cleanup > 0 ? "warn" : undefined, hint: `not going today ${c.not_today - n("not_today")} · not ours ${c.not_ours}`, href: `${view}cleanup` },
        ]}
      />
      <SectionCard title="Send to OptimoRoute">
        <DayActions date={date} labelsCount={ledger.labelsCount} unassigned={unassigned} />
      </SectionCard>
      <SectionCard title="Stops">
        <LedgerTable date={date} ledger={ledger} />
      </SectionCard>
    </>
  );
}
