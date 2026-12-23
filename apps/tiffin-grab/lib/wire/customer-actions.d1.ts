// What the customer's server actions need beyond their own account: the receipt email, picked meals, and the PG names for both.
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { emailOrderReceipt as emailReceiptD1 } from "@/lib/billing/email-receipt.d1";
import { signedReceiptUrl } from "@/lib/billing/receipt-link";
import { setSelection as setSelectionD1 } from "@/lib/menu/selections.service.d1";

export const emailOrderReceipt = async (orderId: string) => {
  const session = await getSession();
  return emailReceiptD1(db, { kind: "customer", userId: session?.user.id ?? "" }, orderId, { signedReceiptUrl });
};
export const selectionsService = { setSelection: (input: Parameters<typeof setSelectionD1>[1]) => setSelectionD1(db, input) };
