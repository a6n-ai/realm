import { requireCustomerIdOrRedirect, requireCustomerSession } from "@/lib/account/customer";
import { readUserRow } from "@/lib/account/current-user";
import { Suspense } from "react";
import { after } from "next/server";
import { expireUnpaidStripeOrders } from "@/lib/orders/unpaid-checkouts";
import { DeliveriesSkeleton } from "@/components/customer/deliveries/deliveries-skeleton";
import { DeliveriesPageView } from "@/components/customer/deliveries/deliveries-page-view";
import { currentMode } from "@/lib/mode/current-mode";
import { loadCustomerDeliveries, type CustomerDeliveriesQuery } from "@/lib/deliveries/view/customer-plan.service";

export type HubSearchParams = Promise<CustomerDeliveriesQuery>;
type SearchParams = HubSearchParams;

export function DeliveriesHub({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<DeliveriesSkeleton />}>
      <MyDeliveriesData searchParams={searchParams} />
    </Suspense>
  );
}

async function MyDeliveriesData({ searchParams }: { searchParams: SearchParams }) {
  const userId = await requireCustomerIdOrRedirect();
  after(() => expireUnpaidStripeOrders({ userId }));

  const session = await requireCustomerSession();
  const user = await readUserRow(session.user.id); // the customer layout already read this row in the request
  const data = await loadCustomerDeliveries(userId, await searchParams, user.name ?? null, await currentMode(userId));
  return <DeliveriesPageView data={data} />;
}
