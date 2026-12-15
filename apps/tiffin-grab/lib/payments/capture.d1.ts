import type { Db } from "@/db/d1/client";
import { capturePayment, type CaptureResult } from "./settle.d1";

export { capturePayment, type CaptureResult };

export type CaptureOpts = {
  actorId?: string | null;
  providerEventId?: string | null;
  fromProvider?: boolean;
};

/**
 * Money arrived: mark the payment paid, credit the ledger (surcharge included), log the verification.
 * Delegates to `capturePayment` in `settle.d1` so capture is one guarded atomic batch and writes the
 * `captured:d1` marker shared with the card/verify settle flows.
 */
export async function markPaymentCaptured(
  db: Db,
  payment: string | { id: string },
  opts: CaptureOpts = {},
): Promise<CaptureResult> {
  const paymentId = typeof payment === "string" ? payment : payment.id;
  return capturePayment(db, paymentId, opts);
}
