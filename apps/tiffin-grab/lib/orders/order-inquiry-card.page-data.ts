import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { inquiryOrderCard } from "@/lib/inquiries/inquiry-links.service";

/** The order page's inquiry summary. A failed lookup is its own state, so the rest of the page still shows. */
export async function orderInquiryCardData(orderId: bigint) {
  try {
    return { card: await inquiryOrderCard(orderId, await resolveSessionVisibleOrgIds(await getSession())) };
  } catch {
    return { failed: true as const };
  }
}

export type OrderInquiryCardData = Awaited<ReturnType<typeof orderInquiryCardData>>;
