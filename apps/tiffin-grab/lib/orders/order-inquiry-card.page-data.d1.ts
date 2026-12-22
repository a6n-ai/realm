import type { Db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { inquiryOrderCard } from "@/lib/inquiries/inquiry-links.d1";

/** The order page's inquiry summary. A failed lookup is its own state, so the rest of the page still shows. */
export async function orderInquiryCardDataD1(db: Db, orderId: string) {
  try {
    const session = await getSession();
    return { card: await inquiryOrderCard(db, orderId, await resolveSessionVisibleOrgIds(session as NonNullable<typeof session>)) };
  } catch {
    return { failed: true as const };
  }
}

export type OrderInquiryCardData = Awaited<ReturnType<typeof orderInquiryCardDataD1>>;
