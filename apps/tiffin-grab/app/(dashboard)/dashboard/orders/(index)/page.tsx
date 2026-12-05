import { Suspense } from "react";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Skeleton } from "@foundry/ui/skeleton";
import { RecommendationGridSkeleton } from "@/components/dashboard/next-item/recommendation-grid";
import { StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { requirePagePermission } from "@/lib/auth/guards";
import { migratedWaiting, newOrderData, nextOrderData, orderListData, orderStats, orderViewCounts } from "@/lib/orders/orders-list.page-data";
import { expireUnpaidStripeOrders } from "@/lib/orders/unpaid-checkouts";
import { NewOrderView, NextOrderView, OrderListView, ordersChromeProps, OrderStatsView, OrderViewsView, StartMigratedView } from "../list-views";
import { OrdersChrome } from "../orders-chrome";
import { OrdersListSkeleton } from "../orders-list";
import { OrdersViewTabs } from "../orders-view-tabs";

type SearchParams = Promise<Record<string, string | undefined>>;

export default async function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  // Ending soon moved to Renewals; keep old bookmarks working.
  if (raw.view === "ending") redirect("/dashboard/renewals?ending=2");
  const { dateNote, listSubtitle, showLegend, statCount } = ordersChromeProps(raw);
  return (
    <OrdersChrome
      startMigrated={
        <Suspense fallback={null}>
          <StartMigratedAction />
        </Suspense>
      }
      newOrder={
        <Suspense fallback={<Skeleton className="h-9 w-32" />}>
          <NewOrderAction />
        </Suspense>
      }
      dateNote={dateNote}
      stats={
        <Suspense key={`${raw.view ?? "all"}:${raw.from}:${raw.to}:${raw.range}`} fallback={<StatCardsSkeleton count={statCount} />}>
          <OrdersStats searchParams={searchParams} />
        </Suspense>
      }
      next={
        <Suspense fallback={<RecommendationGridSkeleton title="Next order" />}>
          <NextOrder searchParams={searchParams} />
        </Suspense>
      }
      tabs={
        <Suspense fallback={<OrdersViewTabs showPayment />}>
          <OrdersViews searchParams={searchParams} />
        </Suspense>
      }
      listSubtitle={listSubtitle}
      showLegend={showLegend}
      list={
        <Suspense fallback={<OrdersListSkeleton />}>
          <OrdersData searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}

async function StartMigratedAction() {
  await requirePagePermission({ order: ["read"] });
  return <StartMigratedView waiting={await migratedWaiting()} />;
}

async function NewOrderAction() {
  await requirePagePermission({ order: ["read"] });
  return <NewOrderView data={await newOrderData()} />;
}

async function OrdersViews({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ order: ["read"] });
  return <OrderViewsView counts={await orderViewCounts(await searchParams)} />;
}

async function OrdersStats({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ order: ["read"] });
  return <OrderStatsView stats={await orderStats(await searchParams)} />;
}

async function NextOrder({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ order: ["read"] });
  return <NextOrderView data={await nextOrderData(await searchParams)} />;
}

async function OrdersData({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ order: ["read"] });
  after(() => expireUnpaidStripeOrders({}));
  return <OrderListView data={await orderListData(await searchParams)} />;
}
