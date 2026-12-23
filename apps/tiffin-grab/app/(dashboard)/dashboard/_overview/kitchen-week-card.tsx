import Link from "@/lib/web/link";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import type { OverviewData } from "@/lib/overview/overview-core";
import { KitchenWeekView } from "./kitchen-week-view";
import { addDaysIso } from "@foundry/commons/util/dates";
import { formatDateOnly } from "@/lib/format/datetime";

const md = (iso: string) => formatDateOnly(iso, { mode: "short" });

/**
 * The week at a glance for the kitchen: tiffins per meal plan, and (all-scope users) containers per
 * dish category from the label sheet. Week arrows move both tabs.
 */
export function KitchenWeekCardView({ data }: { data: Awaited<ReturnType<OverviewData["kitchenData"]>> }) {
  const { plans, dishes, dates, defaultDay, monday, thisMonday } = data;
  const href = (m: string) => (m === thisMonday ? "/dashboard#kitchen-week" : `/dashboard?week=${m}#kitchen-week`);
  const arrows = (
    <div className="flex items-center gap-1">
      <Button size="icon-sm" variant="outline" render={<Link href={href(addDaysIso(monday, -7))} aria-label="Previous week" scroll={false} />}>
          <ChevronLeftIcon />
        </Button>
      {monday !== thisMonday ? (
        <Button size="sm" variant="outline" render={<Link href={href(thisMonday)} scroll={false} />}>This week</Button>
      ) : null}
      <Button size="icon-sm" variant="outline" render={<Link href={href(addDaysIso(monday, 7))} aria-label="Next week" scroll={false} />}>
          <ChevronRightIcon />
        </Button>
    </div>
  );
  return (
    <div id="kitchen-week">
      <ChartCard title="Kitchen week" subtitle={`${md(monday)} to ${md(addDaysIso(monday, 6))}, what the kitchen cooks each day`} action={arrows} fill={false}>
        <KitchenWeekView plans={plans} dishes={dishes} dates={dates} defaultDay={defaultDay} />
      </ChartCard>
    </div>
  );
}
