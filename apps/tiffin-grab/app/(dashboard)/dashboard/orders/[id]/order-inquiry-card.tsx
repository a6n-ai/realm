import { orderInquiryCardData } from "@/lib/orders/order-inquiry-card.page-data";
import { OrderInquiryCardView } from "./order-inquiry-card-view";

/** The order's inquiry: who owns the person, which round this order is, and what is due next. */
export async function OrderInquiryCard({ orderId, orderPublicId, timezone }: { orderId: bigint; orderPublicId: string; timezone: string }) {
  return <OrderInquiryCardView data={await orderInquiryCardData(orderId)} orderPublicId={orderPublicId} timezone={timezone} />;
}
