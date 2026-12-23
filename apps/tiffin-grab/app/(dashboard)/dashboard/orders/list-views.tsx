import { ActivityIcon, AlarmClockIcon, CalendarClockIcon, CalendarOffIcon, CalendarX2Icon, CircleXIcon, FlagIcon, GiftIcon, PackageCheckIcon, PackageIcon, PlayCircleIcon, RefreshCwIcon, ShieldCheckIcon, TruckIcon, UsersIcon, WalletIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@foundry/ui/tooltip";
import { NoAccessNote } from "@/components/auth/no-access-note";
import { StatCards } from "@/components/dashboard/stat-cards";
import type { FacetDef } from "@/components/ds";
import { MISSED_DAYS, MISSED_WHY } from "@/lib/deliveries/missed-filter";
import type { OrderStatIcon } from "@/lib/orders/orders-list-core";
import type { ordersListD1 } from "@/lib/orders/orders-list.page-data.d1";
import { MissedList } from "./missed-list";
import { NewOrderSheet } from "./new-order-sheet";
import { NextOrderCard } from "./next-order-card";
import { OrdersList } from "./orders-list";
import { buildOrdersSpec } from "./orders-spec";
import { OrdersViewTabs } from "./orders-view-tabs";
import { StartMigratedDialog } from "./start-migrated-dialog";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Search = Record<string, string | undefined>;

export function ordersChromeProps(search: Search) {
  const { view } = search;
  const note = (label: string, tip: string) => (
    <Tooltip>
      <TooltipTrigger render={<CalendarOffIcon className="text-muted-foreground size-4" aria-label={label} />} />
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
  return {
    dateNote:
      view === "lookout" || view === "payment" || view === "missed" || search.status === "running" || search.status === "soon"
        ? note("Filter ignored", "Created-date filter ignored for this view")
        : search.cancelledAt === "1"
          ? note("Dated by cancel", "Dated by cancel activity, not order created date")
          : null,
    // The work-queue tabs mark "ignores the date range" with an icon beside the date filter.
    listSubtitle: view === "free" ? "Orders created in the date range that were given free tiffins" : undefined,
    showLegend: view !== "missed",
    statCount: view === "lookout" || view === "payment" || view === "missed" ? 4 : view === "free" ? 3 : 5,
  };
}

export function StartMigratedView({ waiting }: { waiting: number }) {
  // Only while WordPress plans are waiting to be started; gone once the switch-over is done.
  return waiting > 0 ? <StartMigratedDialog waiting={waiting} /> : null;
}

export function OrderViewsView({ counts }: { counts: Loaded<ReturnType<typeof ordersListD1>["orderViewCounts"]> }) {
  return <OrdersViewTabs {...counts} />;
}

const STAT_ICONS: Record<OrderStatIcon, typeof PackageIcon> = {
  package: PackageIcon,
  wallet: WalletIcon,
  review: ShieldCheckIcon,
  overdue: AlarmClockIcon,
  gift: GiftIcon,
  delivered: PackageCheckIcon,
  truck: TruckIcon,
  missed: CalendarX2Icon,
  dateOff: CalendarOffIcon,
  customers: UsersIcon,
  flag: FlagIcon,
  running: PlayCircleIcon,
  calendar: CalendarClockIcon,
  activity: ActivityIcon,
  renewal: RefreshCwIcon,
  cancelled: CircleXIcon,
};

export function OrderStatsView({ stats }: { stats: Loaded<ReturnType<typeof ordersListD1>["orderStats"]> }) {
  if (stats.kind === "refused") return <NoAccessNote />;
  return <StatCards items={stats.cards.map(({ icon, ...card }) => ({ ...card, icon: STAT_ICONS[icon] }))} />;
}

export function NextOrderView({ data }: { data: Loaded<ReturnType<typeof ordersListD1>["nextOrderData"]> }) {
  return <NextOrderCard {...data} />;
}

export function OrderListView({ data }: { data: Loaded<ReturnType<typeof ordersListD1>["orderListData"]> }) {
  if (data.kind === "refused") return <NoAccessNote />;
  if (data.kind === "missed") {
    const spec: FacetDef[] = [
      { kind: "pills", field: "why", label: "Why", options: Object.entries(MISSED_WHY).map(([value, label]) => ({ value, label })) },
      { kind: "select", field: "day", label: "Day", options: [...MISSED_DAYS] },
      { kind: "search", fields: ["customerName", "orderCode", "planName"] },
    ];
    return <MissedList rows={data.rows} anyMissed={data.anyMissed} spec={spec} isAdmin={data.isAdmin} today={data.today} />;
  }
  const { kind: _kind, options, ...list } = data;
  return <OrdersList spec={buildOrdersSpec(options)} {...list} />;
}

export function NewOrderView({ data }: { data: Loaded<ReturnType<typeof ordersListD1>["newOrderData"]> }) {
  return <NewOrderSheet triggerLabel="New order" {...data} />;
}
