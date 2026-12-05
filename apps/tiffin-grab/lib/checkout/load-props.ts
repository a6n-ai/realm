import "server-only";
import type { ComponentProps } from "react";
import { checkoutPaymentMethods } from "@/lib/checkout/payment-methods";
import { getAppSettings } from "@/lib/settings";
import { getContactOnFile } from "@/lib/services/contact-on-file";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { toClientCatalog } from "@/lib/catalog/types";
import { addressService } from "@/lib/services/addresses.service";
import { dropOffsFor } from "@/lib/deliveries/address-drop-off.service";
import { couponsService } from "@/lib/coupons/coupons.service";
import { cardCheckoutContext } from "@/lib/payments/card-checkout-context";
import { resolveProvince } from "@/lib/tax/canada";
import { myRenewalWindows } from "@/lib/deliveries/customer-deliveries.service";
import { pendingFriendGift } from "@/lib/referrals/referrals.service";
import { loadReferralOffer } from "@/lib/referrals/offer";
import type { Checkout } from "@/components/checkout/checkout";
import { getSession } from "@/lib/auth/session";
import { currentUserId } from "@/lib/services/session-service";
import { isProduction } from "@/lib/runtime/env";

export type CheckoutProps = Omit<ComponentProps<typeof Checkout>, "plan" | "closeHref" | "handoff">; // the wizard builds the handoff in the browser

/** Everything Checkout needs for a signed-in customer; null when prod has no payment rail enabled (checkout can't take an order). */
export async function loadCheckoutProps(orgId: string | null): Promise<CheckoutProps | null> {
  const session = await getSession();
  const userId = await currentUserId();
  if (!session?.user || userId == null) throw new Error("loadCheckoutProps needs a signed-in customer");
  const sessionUserId = session.user.id;
  // Pre-fill from the account. Name and email come back read-only and are re-taken from the
  // session server-side; phone and address are editable for this order only.
  const snapshotPromise = loadCatalogSnapshot(orgId);
  const [{ defaultCountry }, snapshot, contact, savedAddresses, coupons, windows, pendingGift, offer] = await Promise.all([
    getAppSettings(),
    snapshotPromise,
    getContactOnFile(userId),
    addressService.list({ userId, orgId }),
    couponsService.listAvailable(userId),
    snapshotPromise.then((s) => myRenewalWindows(userId, s.plans.map((p) => p.foodCategory))),
    pendingFriendGift(userId).catch(() => null),
    loadReferralOffer(),
  ]);
  const referralGift = pendingGift && offer?.friend ? { from: pendingGift.from, figure: offer.friend.big } : null;
  const lastTiffinByCategory = Object.fromEntries(Object.entries(windows).map(([c, w]) => [c, w.lastTiffin]));
  const catalog = toClientCatalog(snapshot);
  const prefill = contact ?? undefined;
  // Auto-apply coupons land on their own; only codes a customer must type are worth suggesting.
  const suggestedCoupons = coupons.filter((c) => !c.autoApply);
  // Province only drives the fee note; an address changed in step 1 keeps the first guess (the server charges by the real one).
  const address = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0] ?? prefill ?? null;
  const province = resolveProvince({ postalCode: address?.postalCode });
  const [cardContext, addressDropOffs] = await Promise.all([
    cardCheckoutContext(sessionUserId, province, address),
    dropOffsFor(savedAddresses.map((a) => a.publicId)),
  ]);

  // Simulated payment is local-only; prod with no rail enabled can't take an order.
  if (isProduction() && (await checkoutPaymentMethods()).length === 0) return null;

  return { defaultCountry, prefill, catalog, savedAddresses, addressDropOffs, suggestedCoupons, lastTiffinByCategory, cardContext, referralGift };
}
