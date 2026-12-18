import { db } from "@/db/d1/client";
import { orderInquiryCardDataD1 } from "@/lib/orders/order-inquiry-card.page-data.d1";

const orderInquiryCardData = (orderId: string) => orderInquiryCardDataD1(db, orderId);
import { OrderInquiryCardView } from "./order-inquiry-card-view";

export async function OrderInquiryCard({ orderId, orderPublicId, timezone }: { orderId: string; orderPublicId: string; timezone: string }) {
  return <OrderInquiryCardView data={await orderInquiryCardData(orderId)} orderPublicId={orderPublicId} timezone={timezone} />;
}
