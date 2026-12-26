import type { IntentResult, IntentStatus } from "@foundry/payments/stripe";
import type { CrmDb } from "../../db/client";
import { createPaymentService } from "./service";
import { settleStripe } from "./settle";

/** What the card popup needs from Stripe, injected so the flow runs without the network in tests. */
export type CardGateway = {
  charge(p: { paymentId: string; amount: number; description: string; tokenId: string }): Promise<IntentResult>;
  status(intentId: string): Promise<IntentStatus>;
  cancelIntent(intentId: string): Promise<void>;
  /** Closes a Stripe page still open for the order. True when the customer has already paid on it. */
  closeLink(sessionId: string): Promise<boolean>;
};

export type CardPayOutcome = { kind: "paid" } | { kind: "processing" } | { kind: "requires_action"; clientSecret: string } | { kind: "failed"; message: string };

const REFUSED: Record<string, string> = {
  nothing_owed: "This order is already paid.",
  order_cancelled: "This order was cancelled, so it cannot be paid.",
  busy: "A payment for this order is already being made. Wait five minutes, then check your plan before you try again.",
};
const UNSURE = "We could not confirm the payment with Stripe. Wait five minutes, then check your plan before you try again.";
const TRY_AGAIN = "We could not take the payment. Try again.";

// Stripe refused the request itself, so no money can have moved. Anything else (a timeout, a server error) may have charged.
const neverCharged = (err: unknown) => ["StripeInvalidRequestError", "StripeAuthenticationError", "StripePermissionError", "StripeRateLimitError"].includes((err as { type?: string } | null)?.type ?? "");

export function createCardPay(db: CrmDb, org: string, stripe: CardGateway, now: () => number = Date.now) {
  const payments = createPaymentService(db, org, now);

  /** Settles from Stripe's own answer, so the order moves on without waiting for the webhook. */
  async function settleIntent(paymentId: string, intentId: string): Promise<IntentStatus["status"]> {
    const s = await stripe.status(intentId);
    if (s.status === "succeeded" && s.paymentRef === paymentId) {
      await settleStripe(db, org, { kind: "paid", eventId: `intent:${intentId}`, piId: intentId, paymentRef: paymentId, amountCents: s.amountReceivedCents, currency: s.currency }, now);
    }
    return s.status;
  }

  /** The earlier attempt must be over before a new charge, or the customer could pay twice. Null when it is. */
  async function endEarlier(paymentId: string, intentId: string): Promise<CardPayOutcome | null> {
    let status: IntentStatus["status"];
    try {
      status = await settleIntent(paymentId, intentId);
    } catch (err) {
      // Made under Stripe keys the kitchen has since replaced (test, then live): this account never had it.
      if ((err as { code?: string }).code === "resource_missing") return null;
      throw err;
    }
    if (status === "requires_action" || status === "requires_payment_method" || status === "other") {
      // It may finish at the bank between the two calls; Stripe then refuses to cancel it and the second look says so.
      await stripe.cancelIntent(intentId).catch(() => {});
      status = await settleIntent(paymentId, intentId);
    }
    if (status === "succeeded") return { kind: "paid" };
    return status === "canceled" ? null : { kind: "processing" };
  }

  return {
    /** Charges what the order still owes. The caller has checked that the order is the customer's own. */
    async pay(orderId: string, userId: string, tokenId: string): Promise<CardPayOutcome> {
      const claim = await payments.claimCard(orderId, userId);
      if (!claim.ok) return { kind: "failed", message: REFUSED[claim.code] ?? TRY_AGAIN };
      const { id, amount, description, intentId } = claim;
      try {
        for (const link of await payments.openLinks(orderId)) {
          if (await stripe.closeLink(link.sessionId)) {
            await payments.releaseCard(claim, intentId);
            return { kind: "processing" };
          }
          await payments.cancel(link.id, { userId });
        }
        const earlier = intentId ? await endEarlier(id, intentId) : null;
        if (earlier) {
          await payments.releaseCard(claim, intentId);
          return earlier;
        }
      } catch (err) {
        console.error("card payment could not start", err);
        await payments.releaseCard(claim, intentId);
        return { kind: "failed", message: TRY_AGAIN };
      }

      let made: IntentResult;
      try {
        made = await stripe.charge({ paymentId: id, amount, description, tokenId });
      } catch (err) {
        console.error("card charge failed", err);
        // Still claimed when unsure: a second charge must wait until the webhook has had time to report the first.
        if (!neverCharged(err)) return { kind: "failed", message: UNSURE };
        await payments.releaseCard(claim, null);
        return { kind: "failed", message: TRY_AGAIN };
      }
      await payments.releaseCard(claim, made.piId);
      if (made.status === "succeeded" && made.piId) {
        // The card is charged. A failure from here on is not the customer's: the webhook settles it.
        await settleIntent(id, made.piId).catch((err) => console.error("card payment settles by webhook", err));
        return { kind: "paid" };
      }
      if (made.status === "requires_action" && made.clientSecret) return { kind: "requires_action", clientSecret: made.clientSecret };
      if (made.status === "processing") return { kind: "processing" };
      return { kind: "failed", message: made.reason ?? TRY_AGAIN };
    },

    /** Where the payment stands after the bank step. */
    async check(orderId: string): Promise<"paid" | "processing"> {
      const last = await payments.lastCard(orderId);
      if (!last) return "processing";
      if (last.paid) return "paid";
      return (await settleIntent(last.id, last.intentId)) === "succeeded" ? "paid" : "processing";
    },
  };
}
