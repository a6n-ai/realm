import { Suspense } from "react";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { PageShell } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { orderDetailData } from "@/lib/orders/order-detail.page-data";
import { expireUnpaidStripeOrders } from "@/lib/orders/unpaid-checkouts";
import { settleStaleOnView } from "@/lib/payments/payment-stripe";
import { OrderDetailBody } from "./detail-view";
import { OrderDetailSkeleton } from "./order-detail-skeleton";
import { OrderInquiryCard } from "./order-inquiry-card";
import { OrderInquiryCardSkeleton } from "./order-inquiry-card-view";

// The full record for ONE order: what it is, what it costs, whether it is paid, and every
// change the customer can make on it (move, swap, address, meal picks) through
// the same server actions, so staff can do it for them. Tabs keep each concern one click away.

type SearchParams = Promise<{ week?: string; free?: string }>;

export default function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  return (
    <PageShell>
      <Suspense fallback={<OrderDetailSkeleton />}>
        <OrderDetail params={params} searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}

async function OrderDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  await requirePagePermission({ order: ["read"] });
  const { id } = await params;
  const result = await orderDetailData(id, await searchParams);
  if (!result) notFound();

  // Lazy status check on view (no cron): settle card payments the webhook may have missed.
  after(() => settleStaleOnView(result.payments));
  after(() => expireUnpaidStripeOrders({ orderId: result.orderId }));

  return (
    <OrderDetailBody
      data={result.page}
      inquiryCard={
        <Suspense fallback={<OrderInquiryCardSkeleton />}>
          <OrderInquiryCard orderId={result.orderId} orderPublicId={result.page.publicId} timezone={result.page.timezone} />
        </Suspense>
      }
    />
  );
}
