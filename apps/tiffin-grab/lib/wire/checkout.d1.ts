// Checkout as the app calls it: the page loader, the cart pricing and the two small reads they share. The global db and the session are bound here.
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { toClientCatalog, type CatalogSnapshot } from "@/lib/catalog/types";
import { checkoutPaymentMethods as checkoutPaymentMethodsFor } from "@/lib/checkout/payment-methods.d1";
import type { CheckoutProps } from "@/lib/checkout/load-props.types";
import { listAvailableCoupons } from "@/lib/coupons/coupons.service.d1";
import { dropOffsFor } from "@/lib/deliveries/address-drop-off.service.d1";
import { myRenewalWindows } from "@/lib/deliveries/customer-deliveries.service.d1";
import { priceCartWith } from "@/lib/orders/quote-core";
import { cardCheckoutContext } from "@/lib/payments/card-checkout-context.d1";
import { loadReferralOfferD1 } from "@/lib/referrals/offer.d1";
import { pendingFriendGift } from "@/lib/referrals/referrals.service.d1";
import { isProduction } from "@/lib/runtime/env";
import { createAddressServiceD1 } from "@/lib/services/addresses.d1";
import { getContactOnFile } from "@/lib/services/contact-on-file.d1";
import { getAppSettingsD1, getDiscountPolicyD1, loadCoinConfigD1 } from "@/lib/settings/settings.d1";
import { resolveProvince } from "@/lib/tax/canada";
import { quoteTrialWith } from "@/lib/trial/quote-core";
import { getTrialSettingsD1 } from "@/lib/trial/trial-settings.d1";
import type { PricingSelections } from "@/lib/pricing";

export { coinQuote } from "@/lib/orders/coin-quote";
export const checkoutPaymentMethods = () => checkoutPaymentMethodsFor(db);
export const loadCoinConfig = (currency?: string) => loadCoinConfigD1(db, currency);
export const loadReferralOffer = () => loadReferralOfferD1(db);

/** Cart pricing for the wizard and staff previews; a trial reads the settings of the client the snapshot was loaded for. */
export const priceCart = (snapshot: CatalogSnapshot, selections: PricingSelections, orgId: string | null = null) =>
  priceCartWith((snap, sel, startBase) => quoteTrialWith((foodCategory) => getTrialSettingsD1(db, orgId, foodCategory), snap, sel, startBase), snapshot, selections);

/** Everything Checkout needs for a signed-in customer; null when prod has no payment rail enabled (checkout can't take an order). */
export async function loadCheckoutProps(orgId: string | null): Promise<CheckoutProps | null> {
  const session = await getSession();
  if (!session?.user) throw new Error("loadCheckoutProps needs a signed-in customer");
  const userId = session.user.id;
  const settings = await getAppSettingsD1(db);
  const snapshotPromise = loadCatalogSnapshotD1(db, settings, orgId);
  const addresses = createAddressServiceD1(db, { zoneFor: async () => null });
  const [snapshot, contact, savedAddresses, coupons, windows, pendingGift, offer] = await Promise.all([
    snapshotPromise,
    getContactOnFile(db, userId),
    addresses.list({ userId, orgId }),
    listAvailableCoupons(db, { discountPolicy: () => getDiscountPolicyD1(db) }, userId),
    snapshotPromise.then((s) => myRenewalWindows(db, userId, s.plans.map((p) => p.foodCategory))),
    pendingFriendGift(db, userId).catch(() => null),
    loadReferralOfferD1(db),
  ]);
  const referralGift = pendingGift && offer?.friend ? { from: pendingGift.from, figure: offer.friend.big } : null;
  const lastTiffinByCategory = Object.fromEntries(Object.entries(windows).map(([c, w]) => [c, w.lastTiffin]));
  const prefill = contact ?? undefined;
  const suggestedCoupons = coupons.filter((c) => !c.autoApply);
  // Province only drives the fee note; an address changed in step 1 keeps the first guess (the server charges by the real one).
  const address = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0] ?? prefill ?? null;
  const province = resolveProvince({ postalCode: address?.postalCode });
  const [cardContext, addressDropOffs] = await Promise.all([
    cardCheckoutContext(db, userId, province, address),
    dropOffsFor(db, savedAddresses.map((a) => a.publicId)),
  ]);
  // Simulated payment is local-only; prod with no rail enabled can't take an order.
  if (isProduction() && (await checkoutPaymentMethodsFor(db)).length === 0) return null;
  return { defaultCountry: settings.defaultCountry, prefill, catalog: toClientCatalog(snapshot), savedAddresses, addressDropOffs, suggestedCoupons, lastTiffinByCategory, cardContext, referralGift };
}
