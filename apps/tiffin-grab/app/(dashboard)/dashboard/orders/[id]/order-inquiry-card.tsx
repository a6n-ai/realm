import { orderInquiryCardData } from "@/lib/orders/order-inquiry-card.page-data";
import { OrderInquiryCardView } from "./order-inquiry-card-view";

export async function OrderInquiryCard({ orderId, orderPublicId, timezone }: { orderId: bigint; orderPublicId: string; timezone: string }) {
  return <OrderInquiryCardView data={await orderInquiryCardData(orderId)} orderPublicId={orderPublicId} timezone={timezone} />;
}
