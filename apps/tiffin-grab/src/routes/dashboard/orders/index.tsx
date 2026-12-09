import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";
import Loading from "@/app/(dashboard)/dashboard/orders/(index)/loading";
import { NewOrderView, NextOrderView, OrderListView, ordersChromeProps, OrderStatsView, OrderViewsView, StartMigratedView } from "@/app/(dashboard)/dashboard/orders/list-views";
import { OrdersChrome } from "@/app/(dashboard)/dashboard/orders/orders-chrome";
import { loadOrders } from "../../../lib/orders.fns";

export const Route = createFileRoute("/dashboard/orders/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  // Keeps old "ending soon" bookmarks working.
  beforeLoad: ({ search }) => {
    if (search.view === "ending") redirect("/dashboard/renewals?ending=2");
  },
  loaderDeps: ({ search }) => ({ query: search }),
  preload: false,
  loader: ({ deps }) => loadOrders({ data: deps.query }),
  pendingComponent: Loading,
  component: function Orders() {
    const page = Route.useLoaderData();
    const { dateNote, listSubtitle, showLegend } = ordersChromeProps(Route.useSearch());
    return (
      <OrdersChrome
        startMigrated={<StartMigratedView waiting={page.migratedWaiting} />}
        newOrder={<NewOrderView data={page.newOrder} />}
        dateNote={dateNote}
        stats={<OrderStatsView stats={page.stats} />}
        next={<NextOrderView data={page.next} />}
        tabs={<OrderViewsView counts={page.counts} />}
        listSubtitle={listSubtitle}
        showLegend={showLegend}
        list={<OrderListView data={page.list} />}
      />
    );
  },
});
