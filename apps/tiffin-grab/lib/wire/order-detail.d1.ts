import { db } from "@/db/d1/client";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { orderDetailData as orderDetailD1 } from "@/lib/orders/order-detail.page-data.d1";
import { orderInquiryCardDataD1 } from "@/lib/orders/order-inquiry-card.page-data.d1";
import { appBaseUrl } from "@/lib/payments/stripe.d1";
import { settleStaleOnView } from "@/lib/wire/payments-pages.d1";
import { proofView } from "@/lib/wire/attachments.d1";
import { expireUnpaidStripeOrders } from "@/lib/wire/customer-pages.d1";
/** Staff order detail with the same names and arguments as the Postgres page-data files, bound to the signed-in staff member and the Worker's D1 database. */
export { expireUnpaidStripeOrders, settleStaleOnView };
export const orderInquiryCardData = (orderId: string) => orderInquiryCardDataD1(db, orderId);
export async function orderDetailData(id: string, { week, free }: { week?: string; free?: string }) {
  const session = await getSession();
  const [visible, orderManage, orderWrite, financeRead, financeCharge, financeRefund, memberUpdate] = await Promise.all([
    resolveSessionVisibleOrgIds(session),
    can({ order: ["manage"] }),
    can({ order: ["write"] }),
    can({ finance: ["read"] }),
    can({ finance: ["charge"] }),
    can({ finance: ["refund"] }),
    can({ member: ["update"] }),
  ]);
  return orderDetailD1(db, id, visible, { orderManage, orderWrite, financeRead, financeCharge, financeRefund, memberUpdate }, { week, free, proofView: (proof, keys) => proofView(proof as Parameters<typeof proofView>[0], keys), payOrigin: appBaseUrl() });
}
