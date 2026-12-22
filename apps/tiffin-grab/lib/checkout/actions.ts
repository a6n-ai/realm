"use server";

import { toCents } from "@/lib/money";
import { ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { resolveAndPersist } from "@foundry/places";
import { getSession } from "@/lib/auth/session.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { getContactOnFile } from "@/lib/services/contact-on-file.d1";
import { assertOnePerson } from "@/lib/orders/one-person";
import type { CreateOrderInput } from "@/lib/orders/create-order.d1";
import { createOrder } from "@/lib/wire/create-order.d1";
import { usersService } from "@/lib/wire/users.d1";
import { sendAccountSetupEmail } from "@/lib/wire/customers.d1";
import { loadCatalogSnapshot } from "@/lib/wire/public-site.d1";
import { db } from "@/db/d1/client";
import { lastRunningTiffinDate } from "@/lib/orders/order-window.d1";
import { findZone, guardPublicWrite } from "@/lib/wire/order-form.d1";
import { parseCanadianPostalCode } from "@/lib/catalog/postal";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { siteForPlanType } from "@/lib/brand";
import { recordWebsiteInquiry } from "@/lib/wire/contact.d1";
import { turnstileKeys } from "@/lib/auth/captcha";
import { runAction, type ActionResult } from "@/lib/actions/action-result";
import type { CardSource, PayByCardResult } from "@/lib/payments/payment-stripe.d1";
import { captureMetaAttribution } from "@/lib/meta/request-context";

export type ConfirmInput = CreateOrderInput & {
  /** Set by checkout when the customer came from /me/renew. */
  renewal?: boolean;
  /** Browser URL at submit — used for Meta event_source_url / fbclid fallback. */
  eventSourceUrl?: string | null;
  /** Turnstile token; checked only when the address is out of zone and the waitlist write runs. */
  captchaToken?: string | null;
  /**
   * True when the wizard origin is "renew" or quick-renew. Distinct from `renewal`,
   * which only locks identity. A running plan in the picked plan's food category also
   * makes it a renewal; the server works that out itself. Meta Purchase CAPI skips both.
   */
  planRenewal?: boolean;
};

// A served checkout returns the created order; an out-of-zone one creates no
// order and takes no payment — it's captured as a waitlist inquiry instead.
export type ConfirmResult =
  | { waitlisted: false; deploymentId: string; publicId: string; paymentPublicId: string }
  | { waitlisted: true };

const log = createLogger("checkout");

// Carries a code so checkout re-prices on it without matching the message.
class TotalChangedError extends ValidationError {
  readonly errorCode = "total_changed";
  constructor() {
    super("Your total changed. Check it and pay again.");
  }
}

// The client priced the address as served, but the server found it out of zone and needs a token.
// Thrown before the waitlist cap is spent; the client fetches a token and retries once.
class CaptchaRequiredError extends ValidationError {
  readonly errorCode = "captcha_required";
  constructor() {
    super("Security check required. Please try again.");
  }
}

/**
 * A brand-new customer (no credential row) gets a set-password verification link. Keyed on the missing credential so it
 * can't fire at someone who has one. Best-effort: never fails the order.
 */
async function maybeSendAccountSetup(email: string | undefined | null): Promise<void> {
  if (!email) return;
  try {
    await sendAccountSetupEmail(email);
  } catch (err) {
    // A password already set / customer not found is the expected steady
    // state, not a failure — only log real send errors.
    if (err instanceof ValidationError) return;
    log.error({ err }, "account-setup email failed");
  }
}

/**
 * Name and email always come from the session, so a crafted payload cannot order under someone else's contact. Phone
 * and address are taken as entered.
 */
async function resolveContact(input: ConfirmInput): Promise<CreateOrderInput["contact"]> {
  const session = await getSession();
  const user = session?.user;
  // No guest orders: the /subscribe email step signs everyone in first, so an
  // order always has an owner who can see payment details and upload proof.
  if (!user) throw new ValidationError("Sign in to place your order.");
  const userId = await currentUserId();
  const fullName = userId == null ? undefined : (await getContactOnFile(db, userId))?.fullName?.trim();
  if (!user.email || !fullName) throw new ValidationError("Your account is missing a name or email. Update it from Account.");
  if (!input.contact.addressLine?.trim() || !input.contact.postalCode?.trim()) {
    throw new ValidationError("Enter your delivery address.");
  }
  return { ...input.contact, fullName, email: user.email };
}

// Returned, never thrown: a thrown ValidationError's message may not reach the browser.
export async function confirmSubscription(rawInput: ConfirmInput): Promise<ActionResult<ConfirmResult>> {
  return runAction(() => placeSubscription(rawInput));
}

export type PayCheckoutInput = ConfirmInput & { paymentPublicId: string | null; source: CardSource; acceptSurcharge: boolean;
  /** The base total (cents, before any card fee) the customer saw; a different charge is refused. */
  expectedAmountCents: number;
};

/**
 * A retry reuses its order only if every input matches and a fresh quote equals its amount; otherwise a new order
 * cancels the older unpaid one.
 * One card flow per customer at a time (lock shared with /me/pay).
 */
export async function payCheckout(
  input: PayCheckoutInput,
): Promise<ActionResult<{ paymentPublicId: string; deploymentId: string; result: PayByCardResult }>> {
  return runAction(async () => {
    const { paymentPublicId: reuseId, source, acceptSurcharge, expectedAmountCents, captchaToken, ...order } = input;
    if (order.paymentMethodId !== "stripe") throw new ValidationError("Choose card to pay now.");
    const session = await getSession();
    if (!session?.user) throw new ValidationError("Sign in to place your order.");
    const userPublicId = session.user.id;
    const { withCustomerPayLock, PAY_IN_PROGRESS } = await import("@/lib/payments/customer-pay-lock.d1");

    return withCustomerPayLock(userPublicId, async () => {
      let paymentPublicId: string;
      let deploymentId: string;
      const reusable = reuseId ? await findReusableCheckout(reuseId, userPublicId, order) : null;
      if (reusable) {
        ({ paymentPublicId, deploymentId } = reusable);
      } else {
        if (await replaceUnpaidCheckouts(userPublicId)) throw new ValidationError(PAY_IN_PROGRESS);
        const placed = await placeSubscription({ ...order, captchaToken });
        if (placed.waitlisted) throw new ValidationError("We do not deliver to that address yet. We have added you to our waitlist.");
        ({ paymentPublicId, deploymentId } = placed);
        await stampInputsFingerprint(paymentPublicId, order);
      }
      // The wallet/card sheet was priced client-side; never charge a different number than it showed.
      if (toCents(await paymentAmount(paymentPublicId)) !== expectedAmountCents) {
        throw new TotalChangedError();
      }
      const [{ payByCard }, { appBaseUrl }] = await Promise.all([import("@/lib/payments/payment-stripe.d1"), import("@/lib/payments/stripe.d1")]);
      const result = await payByCard({
        paymentPublicId,
        userPublicId,
        source,
        acceptSurcharge,
        returnUrl: `${appBaseUrl()}/me/pay/${paymentPublicId}?return=1`,
      });
      return { paymentPublicId, deploymentId, result };
    });
  });
}

async function paymentAmount(paymentPublicId: string): Promise<string> {
  const [{ eq }, { payments }] = await Promise.all([import("drizzle-orm"), import("@/db/d1/schema")]);
  const [p] = await db.select({ amount: payments.amount }).from(payments).where(eq(payments.id, paymentPublicId)).limit(1);
  return p?.amount ?? "NaN";
}

/**
 * True when an older card order is mid-charge (the replace step skips it, so a new order could charge both).
 * Otherwise cancels the customer's unpaid card orders, which releases the coins they hold for the new order.
 */
async function replaceUnpaidCheckouts(userPublicId: string): Promise<boolean> {
  const [{ hasChargeInFlight }, { cancelUnpaidCheckouts }, { stripeRuntime }, { createOrderOutside }] = await Promise.all([
    import("@/lib/payments/stripe-expiry.d1"),
    import("@/lib/orders/unpaid-checkouts.d1"),
    import("@/lib/payments/stripe.d1"),
    import("@/lib/wire/create-order.d1"),
  ]);
  const stripe = (await stripeRuntime())?.stripe;
  if (await hasChargeInFlight(db, stripe ? { retrieve: (id) => stripe.paymentIntents.retrieve(id), cancel: (id) => stripe.paymentIntents.cancel(id) } : null, userPublicId)) return true;
  await cancelUnpaidCheckouts(db, createOrderOutside().unpaid, userPublicId);
  return false;
}

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, stable(x)]));
  }
  return v;
}

/** Every submitted field, so reuse can't miss one the order table stores in a normalized form. */
async function inputsFingerprint(input: ConfirmInput): Promise<string> {
  const { createHash } = await import("node:crypto");
  // Name and email are re-taken from the session by resolveContact, so they never distinguish an order.
  const { fullName: _n, email: _e, ...contact } = input.contact;
  return createHash("sha256").update(JSON.stringify(stable({ ...input, contact }))).digest("hex");
}

async function stampInputsFingerprint(paymentPublicId: string, input: ConfirmInput) {
  const [{ eq, sql }, { orders, payments }] = await Promise.all([import("drizzle-orm"), import("@/db/d1/schema")]);
  const checkoutInputs = await inputsFingerprint(input);
  // json_patch merges the fingerprint into the stored receipt without rewriting the rest of it.
  await db
    .update(orders)
    .set({ pricingSnapshot: sql`json_patch(coalesce(${orders.pricingSnapshot}, '{}'), ${JSON.stringify({ checkoutInputs })})` as never })
    .where(eq(orders.id, sql`(select ${payments.orderId} from ${payments} where ${payments.id} = ${paymentPublicId})`));
}

async function findReusableCheckout(paymentPublicId: string, userPublicId: string, input: CreateOrderInput & { paymentMethodId?: string | null }) {
  // Lazy: keeps the confirm-only path (and its tests) free of the db and Stripe module graph.
  const [{ findOpenCardCheckout }, { reprice }] = await Promise.all([import("@/lib/orders/unpaid-checkouts.d1"), import("@/lib/wizard/actions")]);
  const row = await findOpenCardCheckout(db, paymentPublicId, userPublicId);
  if (!row) return null;

  const { order } = row;
  const stored = order.pricingSnapshot as { checkoutInputs?: string };
  if (!stored.checkoutInputs || stored.checkoutInputs !== (await inputsFingerprint(input))) return null;
  const c = input.contact;
  const codes = [...(input.couponCodes ?? []), ...(input.couponCode ? [input.couponCode] : [])];
  const fresh = await reprice(input.selections, codes, input.planKey, "stripe", input.coins, c.postalCode, c.addressLine, c.city);
  if ("error" in fresh || fresh.pricing.total.toFixed(2) !== row.amount) return null;
  return { paymentPublicId, deploymentId: order.deploymentId };
}

async function placeSubscription(rawInput: ConfirmInput): Promise<ConfirmResult> {
  // Resolve the contact FIRST: serviceability, geocoding and tax below must all
  // run against the identity and address the order will actually be placed with.
  const { renewal: _renewal = false, eventSourceUrl, planRenewal = false, captchaToken, ...rest } = rawInput;
  const contact = await resolveContact(rawInput);
  // A malformed postal code is a typo to fix, not a lead for the waitlist.
  const input: CreateOrderInput = { ...rest, contact: { ...contact, postalCode: parseCanadianPostalCode(contact.postalCode) } };

  // Enforced here, not only on the client (its check is optional): an out-of-zone checkout never
  // creates an order or takes payment; it is captured as a waitlist inquiry instead.
  const orgId = await resolveRequestOrg();
  const { zones, plans } = await loadCatalogSnapshot(orgId);
  const address = [input.contact.addressLine, input.contact.city, input.contact.postalCode].filter(Boolean).join(", ");
  if ((await findZone(zones, { postalCode: input.contact.postalCode, address }, orgId)) == null) {
    // Captcha off (no keys) means no token is ever issued, so the token is only demanded when it can be checked.
    if (!captchaToken && turnstileKeys()) throw new CaptchaRequiredError();
    await guardPublicWrite("checkout-waitlist", captchaToken, 10);
    await recordWebsiteInquiry({
      fullName: input.contact.fullName,
      phone: input.contact.phone,
      email: input.contact.email,
      postalCode: input.contact.postalCode,
    }, { detailsSource: "waitlist", site: siteForPlanType(plans?.find((p) => p.key === input.planKey)?.planType) });
    return { waitlisted: true };
  }

  assertOnePerson(input);
  const session = await getSession();
  // session.user.id is the public_id; createOrder resolves it to the internal bigint.
  const userId = session?.user?.id ?? null;
  // The plan the customer actually picked decides the renewal: a running plan of ANOTHER food
  // category is a new purchase (it may overlap), so the client's flag cannot speak for it.
  const ownerId = userId ? await currentUserId() : null;
  const category = plans?.find((p) => p.key === input.planKey)?.foodCategory;
  const renewsRunningPlan = ownerId != null && category != null && (await lastRunningTiffinDate(db, ownerId, category)) != null;

  // The client never sends lat/lng at all — a client could assert any
  // coordinate regardless of the typed address. This is the public checkout
  // entry point (a Server Action a request can call directly), so re-resolve
  // the address text server-side here and store only that result; a resolve
  // failure just stores null.
  const resolvedDelivery = input.contact.addressLine.trim()
    ? await resolveAndPersist({
        address: [input.contact.addressLine, input.contact.city, input.contact.postalCode]
          .filter(Boolean)
          .join(", "),
      }).catch(() => null)
    : null;

  // A plan needs a phone, and it lives on the account: the number confirmed here becomes the
  // account's, so the next checkout (and delivery updates) already have it. Before the order,
  // so a number another account holds fails here instead of after the order exists.
  if (userId) await usersService.updateContact(userId, { phone: input.contact.phone ?? "" });

  // `input` is the request's own object: staff-only fields are cleared below, never taken from it.
  // Meta click IDs + IP/UA are captured on the customer's request; verifyPayment later runs from Stripe/staff and must
  // not read headers.
  const metaAttribution = await captureMetaAttribution({ eventSourceUrl });
  const result = await createOrder(
    {
      ...input,
      contact: { ...input.contact, lat: resolvedDelivery?.lat ?? null, lng: resolvedDelivery?.lng ?? null },
      repCoupon: null,
      currentOwner: null,
    },
    {
      actorId: userId,
      ownerUserId: userId,
      orgId,
      metaAttribution,
      metaPurchaseEligible: !(planRenewal || renewsRunningPlan),
    },
  );
  await maybeSendAccountSetup(input.contact.email);
  return { waitlisted: false, ...result };
}
