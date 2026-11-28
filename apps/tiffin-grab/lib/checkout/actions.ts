"use server";

import { toCents } from "@/lib/money";
import { ValidationError } from "@foundry/commons";
import { createLogger } from "@foundry/commons/logger";
import { resolveAndPersist } from "@foundry/places";
import { getSession } from "@/lib/auth/session";
import { currentUserId } from "@/lib/services/session-service";
import { userIdByPublicId } from "@/lib/identity/user-ids";
import { getContactOnFile } from "@/lib/services/contact-on-file";
import { assertOnePerson, createOrder, type CreateOrderInput } from "@/lib/orders/create-order";
import { usersService } from "@/lib/services/users.service";
import { sendAccountSetupEmail } from "@/lib/services/customers.service";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { db } from "@/db/client";
import { lastRunningTiffinDate } from "@/lib/orders/order-window";
import { findZone } from "@/lib/catalog/zone-match";
import { parseCanadianPostalCode } from "@/lib/catalog/postal";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { siteForPlanType } from "@/lib/brand";
import { recordWebsiteInquiry } from "@/lib/landing/inquiry-intake";
import { guardPublicWrite } from "@/lib/auth/public-write-guard";
import { turnstileKeys } from "@/lib/auth/captcha";
import { runAction, type ActionResult } from "@/lib/actions/action-result";
import type { CardSource, PayByCardResult } from "@/lib/payments/payment-stripe";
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
 * A checkout that provisions a brand-new customer (no credential row yet) gets a
 * "set your password" email — a verification link that, via
 * autoSignInAfterVerification, signs them in and lands on /set-password. Keyed on
 * the absence of a credential, not on a flag, so it can't fire at someone who
 * already has a password. Best-effort: never fails the order.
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
 * A signed-in customer's identity is their account's, never the request's: name
 * and email are always re-taken from the session, so a crafted payload cannot
 * place an order under someone else's contact. Phone, address and delivery
 * instructions are accepted as entered (validated downstream by createOrder) and
 * apply to this order only; nothing is written back to the profile.
 */
async function resolveContact(input: ConfirmInput): Promise<CreateOrderInput["contact"]> {
  const session = await getSession();
  const user = session?.user;
  // No guest orders: the /subscribe email step signs everyone in first, so an
  // order always has an owner who can see payment details and upload proof.
  if (!user) throw new ValidationError("Sign in to place your order.");
  const userId = await currentUserId();
  const fullName = userId == null ? undefined : (await getContactOnFile(userId))?.fullName?.trim();
  if (!user.email || !fullName) throw new ValidationError("Your account is missing a name or email. Update it from Account.");
  if (!input.contact.addressLine?.trim() || !input.contact.postalCode?.trim()) {
    throw new ValidationError("Enter your delivery address.");
  }
  return { ...input.contact, fullName, email: user.email };
}

// Returned, never thrown: a thrown ValidationError (staff email, missing address,
// weekend start, ...) reaches the browser as a message-less React error #441.
export async function confirmSubscription(rawInput: ConfirmInput): Promise<ActionResult<ConfirmResult>> {
  return runAction(() => placeSubscription(rawInput));
}

export type PayCheckoutInput = ConfirmInput & { paymentPublicId: string | null; source: CardSource; acceptSurcharge: boolean;
  /** The base total (cents, before any card fee) the customer saw; a different charge is refused. */
  expectedAmountCents: number;
};

/**
 * The card order is created only when the customer presses Pay. A retry (declined card, 3DS
 * abandoned) passes the payment it got back and reuses that order only if every submitted input
 * matches the ones it was placed with and a fresh server quote still equals its amount; anything
 * else gets a fresh order, which cancels the older unpaid one.
 *
 * One card flow per customer at a time (checkout and /me/pay share the lock): a concurrent call
 * fails with "A payment is already in progress." instead of creating or charging a second order.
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
    const { withCustomerPayLock, PAY_IN_PROGRESS } = await import("@/lib/payments/customer-pay-lock");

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
      const [{ payByCard }, { appBaseUrl }] = await Promise.all([import("@/lib/payments/payment-stripe"), import("@/lib/payments/stripe")]);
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
  const [{ eq }, { db }, { payments }] = await Promise.all([import("drizzle-orm"), import("@/db/client"), import("@/db/schema")]);
  const [p] = await db.select({ amount: payments.amount }).from(payments).where(eq(payments.publicId, paymentPublicId)).limit(1);
  return p?.amount ?? "NaN";
}

/**
 * True when an older card order is mid-charge (the replace step skips it, so a new order could charge both).
 * Otherwise cancels the customer's unpaid card orders, which releases the coins they hold for the new order.
 */
async function replaceUnpaidCheckouts(userPublicId: string): Promise<boolean> {
  const [{ hasChargeInFlight }, { cancelUnpaidCheckouts }] = await Promise.all([import("@/lib/payments/stripe-expiry"), import("@/lib/orders/unpaid-checkouts")]);
  const userId = await userIdByPublicId(userPublicId);
  if (!userId) return false;
  if (await hasChargeInFlight(userId)) return true;
  await cancelUnpaidCheckouts(userId);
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
  const [{ eq, sql }, { db }, { orders, payments }] = await Promise.all([import("drizzle-orm"), import("@/db/client"), import("@/db/schema")]);
  const checkoutInputs = await inputsFingerprint(input);
  await db
    .update(orders)
    .set({ pricingSnapshot: sql`${orders.pricingSnapshot} || ${JSON.stringify({ checkoutInputs })}::jsonb` })
    .where(eq(orders.id, sql`(select ${payments.orderId} from ${payments} where ${payments.publicId} = ${paymentPublicId})`));
}

/**
 * A payment is reusable only while it is a live, unexpired card checkout of this customer's pending
 * order AND the order was placed from exactly these inputs AND a fresh server quote (coupons, coins,
 * tax) still equals what the payment will charge.
 */
async function findReusableCheckout(paymentPublicId: string, userPublicId: string, input: CreateOrderInput & { paymentMethodId?: string | null }) {
  // Lazy: keeps the confirm-only path (and its tests) free of the db and Stripe module graph.
  const [{ findOpenCardCheckout }, { reprice }] = await Promise.all([import("@/lib/orders/unpaid-checkouts"), import("@/lib/wizard/actions")]);
  const row = await findOpenCardCheckout(paymentPublicId, userPublicId);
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

  // Defense-in-depth: rep coupons flow only through the staff convert path. Never
  // honor a repCoupon arriving on the public checkout payload — even from a
  // logged-in member whose owner==actor check would otherwise pass — so the role
  // boundary is explicit rather than incidental.
  // Capture Meta click IDs + IP/UA on the *customer's* request — verifyPayment
  // later runs from Stripe/staff and must not read headers for CAPI.
  const metaAttribution = await captureMetaAttribution({ eventSourceUrl });
  const result = await createOrder(
    {
      ...input,
      contact: { ...input.contact, lat: resolvedDelivery?.lat ?? null, lng: resolvedDelivery?.lng ?? null },
      repCoupon: null,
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
