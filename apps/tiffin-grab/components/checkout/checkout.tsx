"use client";

import { formatAddressLine } from "@/lib/catalog/address-line";
import { useTimezone } from "@foundry/design-system/timezone-provider";
import { useAppCurrency, useFormatMoney } from "@/components/app-currency";
import { sanitizeClientError } from "@foundry/commons/util/client-error";
import { toCents } from "@/lib/money";
import { PaymentInstructions } from "@/components/payment-instructions";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { formatPhoneNumberIntl, type Country } from "react-phone-number-input";
import { PhoneInput } from "@foundry/ui/phone-input";
import { PhoneCountrySheet } from "@/components/kit/phone-country-sheet";
import type { PricingResult } from "@/lib/pricing";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import {
  reprice,
  validatePostal,
  type AppliedCoupon,
  type CheckoutPaymentMethod,
  type RepriceResult,
} from "@/lib/wizard/actions";
import { confirmSubscription, payCheckout } from "@/lib/checkout/actions";
import { abandonCard, confirmReturn, newCustomerSession } from "@/lib/payments/pay-actions";
import { trackMeta } from "@foundry/meta-pixel/client";
import { pageSite, trackMetaCustom } from "@/lib/meta/browser";
import { sendMetaClientEvent } from "@/lib/meta/actions";
import { orderSubmittedEventId } from "@/lib/meta/event-ids";
import { CardPay, CardPayProvider, ExpressPay, PaidSwitch, useWarmStripe, type PaidInfo, type ReceiptView } from "@/components/payments/card-pay";
import { SavedCardNotice } from "@/components/payments/saved-card-notice";
import { EtransferDialog } from "@/components/payments/etransfer-dialog";
import { PaidPage } from "@/components/payments/paid-page";
import { ReceiptPrinter, type Receipt } from "@/components/payments/receipt-printer";
import { isPaid, markPaid, useBounceAfterPaid } from "@/lib/wizard/paid-flag";
import { receiptLines } from "@/lib/payments/receipt-lines";
import { PaymentMethodCards } from "./payment-method-cards";
import { updateSavedAddress } from "@/lib/account/address-actions";
import type { CardCheckoutContext } from "@/lib/payments/card-checkout-context";
import { billingAddress, e164 } from "@/lib/payments/billing-address";
import type { CardSource } from "@/lib/payments/payment-stripe";
import { createWebsiteInquiry } from "@/lib/landing/contact-actions";
import { getCaptchaToken } from "@/lib/auth/captcha-client";
import { needsCaptchaToken } from "@/lib/checkout/captcha-gate";
import { toast } from "@foundry/ui/toast";
import { emailSchema, phoneSchema } from "@foundry/commons";
import { asWizardOrigin, originHref, parsePlanSteps, wizardSession } from "@/lib/wizard/session";
import { mealCheckoutFacts } from "@/lib/health-form/meal-form";
import { firstBlockedStep, mealNote, pickedAddons, reconcileSelections, type WizardOrigin, type WizardSelections } from "@/lib/wizard/selections";

function isPlanRenewalCheckout(): boolean {
  return wizardSession.origin() === "renew";
}
import { OrderSummary, startLabel } from "@/components/checkout/order-summary";
import { HealthBrandLink } from "@/components/brand-logo";
import { SubscribeChrome } from "@/components/wizard/subscribe-chrome";
import { CHECKOUT_STEPS, Progress } from "@/components/wizard/progress";
import { BottomBar, Button, buttonClass, Label, PillToggle, Sheet, InfoBar } from "@/components/kit";
import { AddressFields } from "@/components/address/address-fields";
import { isFullPostalCode } from "@/lib/catalog/postal";
import { DropOffPicker } from "@/components/address/drop-off";
import { dropOffCatalog, validDropOff, type DropOffValue } from "@/lib/catalog/drop-off";
import type { SavedAddress } from "@foundry/address";
import { CheckoutAddressPicker } from "@/components/checkout/checkout-address-picker";
import { gtagEvent } from "@foundry/google-analytics/client";
import { Check, ChevronRight, Coins, Info, Lock, MapPin, Plus, Tag, X } from "lucide-react";
import { StatusBanner, toneClasses } from "@/components/checkout/status-banner";
import { discountLine } from "@/components/customer/home/coupons-section";
import { ReferralGift } from "@/components/wizard/referral-gift";
import type { AvailableCoupon, CouponErrorCode } from "@/lib/coupons/coupons.service";
import { isSubmitEnter } from "@/lib/enter-key";

const TITLES = { 0: "Renew your plan.", 1: "Where should we deliver?", 2: "How would you like to pay?" } as const;
const H = "text-muted-foreground text-footnote font-semibold tracking-[0.02em]";
// @foundry/ui PhoneInput is one joined field (country button + number). Make its wrapper the kit's 52px flat field
// (one fill, no outline, focus ring around the whole thing) and let both halves sit transparent inside it.
const PHONE = [
  "[&>div]:h-[52px] [&>div]:overflow-hidden [&>div]:rounded-2xl [&>div]:bg-foreground/7",
  "[&>div]:transition-shadow [&>div:has(input:focus-visible)]:ring-2 [&>div:has(input:focus-visible)]:ring-primary",
  "[&>div>button]:!h-full [&>div>button]:pl-4",
  "[&_input]:!h-full [&_input]:!rounded-none [&_input]:!border-0 [&_input]:!bg-transparent [&_input]:!shadow-none [&_input]:!ring-0 [&_input]:!text-base [&_input]:pl-1",
].join(" ");

type Contact = {
  fullName: string;
  phone: string;
  email: string;
  addressLine: string;
  addressUnit?: string;
  city: string;
  postalCode: string;
  deliveryInstructions?: string;
};
const emptyContact: Contact = {
  fullName: "",
  phone: "",
  email: "",
  addressLine: "",
  addressUnit: "",
  city: "",
  postalCode: "",
  deliveryInstructions: "",
};

type AddressDraft = Pick<Contact, "addressLine" | "addressUnit" | "city" | "postalCode" | "deliveryInstructions">;
const EMPTY_ADDRESS: AddressDraft = { addressLine: "", addressUnit: "", city: "", postalCode: "", deliveryInstructions: "" };
/** A new address starts with the postal code the visitor already checked on the builder. */
function newAddress(): AddressDraft {
  return { ...EMPTY_ADDRESS, postalCode: wizardSession.postal()?.postal ?? "" };
}
const addressOf = (c: Contact): AddressDraft => ({
  addressLine: c.addressLine,
  addressUnit: c.addressUnit ?? "",
  city: c.city,
  postalCode: c.postalCode,
  deliveryInstructions: c.deliveryInstructions ?? "",
});

const oneLine = formatAddressLine;

function addressFields(a: SavedAddress): Partial<Contact> {
  return {
    addressLine: a.addressLine,
    addressUnit: a.addressUnit ?? "",
    city: a.city,
    postalCode: a.postalCode,
    deliveryInstructions: a.deliveryInstructions ?? "",
  };
}

function formatChargeHint(item: { chargeType: "none" | "fixed" | "percent"; chargeValue: number }, money: (n: number) => string) {
  if (item.chargeType === "none" || item.chargeValue === 0) return "Free";
  if (item.chargeType === "fixed") return `+${money(item.chargeValue)}`;
  if (item.chargeType === "percent") return `+${item.chargeValue}%`;
  return "";
}

const noSubscribe = () => () => {};

/** Quick renew's plan picks over this order's own delivery fields (drop-off and address type belong to Delivery, not Plan). */
const withPlan = (own: WizardSelections, p: WizardSelections): WizardSelections => ({
  ...p,
  deliveryTagId: own.deliveryTagId,
  deliveryStrategyIds: own.deliveryStrategyIds,
  addressTagId: own.addressTagId,
});

/** Quick renew hands Checkout its Plan step: Plan → Delivery → Payment then run on one page with no navigation between them. */
export type CheckoutPlanSlot = {
  body: ReactNode;
  selections: WizardSelections;
  /** The plan step's own quote; shown only while Plan is open. Checkout's `result` is what Pay charges. */
  price: PricingResult | null;
  canContinue: boolean;
  pending?: boolean;
  /** Top-bar control shown while Plan is open. */
  trailing?: ReactNode;
};

/** The plan builder (Wizard) hands Checkout its finished picks in memory, so Delivery and Payment open in place instead of navigating to /checkout. */
export type CheckoutHandoff = {
  selections: WizardSelections;
  origin: WizardOrigin;
  planSteps: string[];
  quoteCodes?: string[];
  /** Coins the customer agreed to on a staff estimate. */
  quoteCoins?: number;
  onEditPlan: () => void;
};

/** reprice answered with a reason (stale cart), as opposed to failing outright. */
class UnpriceableCart extends Error {}

/** True at or above `px`; false on the server and where matchMedia is missing (tests), i.e. the phone layout. */
function useMinWidth(px: number) {
  const q = `(min-width: ${px}px)`;
  return useSyncExternalStore(
    (cb) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const m = window.matchMedia(q);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => typeof window.matchMedia === "function" && window.matchMedia(q).matches,
    () => false,
  );
}

export function Checkout({
  defaultCountry,
  closeHref = "/me",
  prefill,
  catalog,
  savedAddresses = [],
  addressDropOffs = {},
  suggestedCoupons = [],
  referralGift = null,
  lastTiffinByCategory = {},
  cardContext = null,
  plan,
  handoff,
}: {
  plan?: CheckoutPlanSlot;
  handoff?: CheckoutHandoff;
  defaultCountry: Country;
  closeHref?: string;
  /** Present only for a signed-in customer: their account's contact. */
  prefill?: Partial<Contact>;
  catalog?: ClientCatalogSnapshot;
  /** Customer's saved addresses (default first); empty before they save one. */
  savedAddresses?: SavedAddress[];
  /** Saved address public id → its drop-off. */
  addressDropOffs?: Record<string, DropOffValue>;
  /** Live coupons a customer has to type in (auto-apply ones are excluded); shown as tap-to-apply chips. */
  suggestedCoupons?: AvailableCoupon[];
  /** A referred customer's friend reward, still to come: shown beside the coupons so it never looks lost. */
  referralGift?: { from: string | null; figure: string } | null;
  /** Last tiffin of the customer's running plan(s) per food category, so a later start date explains itself. */
  lastTiffinByCategory?: Record<string, string | null>;
  /** Stripe card context for the Pay step; null when Stripe isn't set up. */
  cardContext?: CardCheckoutContext | null;
}) {
  const currency = useAppCurrency();
  const timeZone = useTimezone();
  const money = useFormatMoney();
  const router = useRouter();
  const bouncing = useBounceAfterPaid();
  // Set once confirmSubscription placed an e-Transfer order: the dialog takes over from navigating to /activate.
  const [etransfer, setEtransfer] = useState<{ paymentPublicId: string; deploymentId: string; receipt: Receipt } | null>(null);
  const [etransferOpen, setEtransferOpen] = useState(false);
  const [etransferDone, setEtransferDone] = useState(false);
  const proofSent = useRef(false);
  const markProofSent = useCallback(() => { proofSent.current = true; }, []);
  const dropOff = dropOffCatalog(catalog?.deliveryCharges, catalog?.waivers);
  const defaultAddress = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0] ?? null;
  /** A saved plan, plus the default address's own drop-off unless this order already chose one. */
  const seedFrom = (saved: WizardSelections): WizardSelections => {
    const parsed = catalog ? reconcileSelections(catalog, saved) : saved;
    const own = defaultAddress ? addressDropOffs[defaultAddress.publicId] : undefined;
    const ownPick = own && !parsed.deliveryTagId ? validDropOff(dropOff, own) : null;
    return ownPick ? { ...parsed, deliveryTagId: ownPick.tagId, deliveryStrategyIds: ownPick.strategyIds } : parsed;
  };
  const seed = (raw: string) => seedFrom(JSON.parse(raw) as WizardSelections);
  // Read during render on a client navigation (wizard → checkout) so the page arrives filled and the
  // page transition animates real content; the server snapshot is null, so a full load seeds after hydration.
  const storedRaw = useSyncExternalStore(noSubscribe, () => (prefill ? wizardSession.selectionsRaw() : null), () => null);
  const storedOrigin = useSyncExternalStore(noSubscribe, wizardSession.origin, () => null);
  const storedPlanSteps = useSyncExternalStore(noSubscribe, wizardSession.planStepsRaw, () => null);
  // Kept in state: markPaid clears storage, and the paid screen must still show the same bar.
  const [planSteps, setPlanSteps] = useState<string[]>(() => (plan ? ["Plan"] : handoff ? handoff.planSteps : parsePlanSteps(storedPlanSteps)));
  const [ownSelections, setSelections] = useState<WizardSelections | null>(() => (plan ? seedFrom(plan.selections) : handoff ? seedFrom(handoff.selections) : storedRaw ? seed(storedRaw) : null));
  const [result, setResult] = useState<PricingResult | null>(null);
  const [step, setStep] = useState<0 | 1 | 2>(plan ? 0 : 1);
  // While Plan is open its live picks drive the aside and summary; every other step reads this order's own copy.
  const selections = useMemo(
    () => (plan && step === 0 && ownSelections ? withPlan(ownSelections, plan.selections) : ownSelections),
    [plan, step, ownSelections],
  );
  // Which way the step slid, so Back on Delivery returns to Plan the way it came.
  const [seenStep, setSeenStep] = useState(step);
  const [dir, setDir] = useState<1 | -1>(1);
  if (seenStep !== step) {
    setSeenStep(step);
    setDir(step > seenStep ? 1 : -1);
  }
  // null = the customer is typing a new address (always the case with no saved address).
  const [addressPublicId, setAddressPublicId] = useState<string | null>(defaultAddress?.publicId ?? null);
  const [contact, setContact] = useState<Contact>({
    ...emptyContact,
    ...prefill,
    ...(defaultAddress ? addressFields(defaultAddress) : {}),
  });
  const [zone, setZone] = useState<{ served: boolean; name?: string; slotWindow?: string | null } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  // Typed codes that landed in the price; several can stack, each removable on its own.
  const [appliedCodes, setAppliedCodes] = useState<string[]>([]);
  const [applied, setApplied] = useState<AppliedCoupon[]>([]);
  const [couponState, setCouponState] = useState<{ status: "idle" | "checking" | "applied" | "error"; message?: string; errorCode?: CouponErrorCode }>({ status: "idle" });
  const [coinsInput, setCoinsInput] = useState("");
  const [appliedCoins, setAppliedCoins] = useState(0);
  const [coinsApplied, setCoinsApplied] = useState<{ coins: number; amount: number } | null>(null);
  const [coinBalance, setCoinBalance] = useState<number | null>(null);
  const [coinsToEarn, setCoinsToEarn] = useState<number | null>(null);
  const [coinCap, setCoinCap] = useState<RepriceResult["coinCap"]>(null);
  const [coinsState, setCoinsState] = useState<{ status: "idle" | "checking" | "applied" | "error"; message?: string }>({ status: "idle" });
  const [waitlisted, setWaitlisted] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<CheckoutPaymentMethod[]>([]);
  const [paymentMethodId, setPaymentMethodId] = useState<string | null>(null);
  // Payment methods arrive with the price; if that load fails the payment step offers a retry.
  const [priceFailed, setPriceFailed] = useState(false);
  // The server's reason this cart can't be priced; Retry can't fix it, Back can.
  const [priceError, setPriceError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  // The address sheet's working copy; null = closed. Saved into `contact` only on "Use this address".
  const [editor, setEditor] = useState<AddressDraft | null>(null);
  // The saved address the sheet is editing (its public id); null = the sheet edits the typed-in draft.
  const [editingSaved, setEditingSaved] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  // Local copy so an edit made here shows at once, without waiting on the page to refetch.
  const [addresses, setAddresses] = useState(savedAddresses);
  // The typed-in address, kept apart from `contact` so picking a saved address doesn't lose it.
  // Starts as the account's address on file when there is no address book yet.
  const [draft, setDraft] = useState<AddressDraft | null>(
    savedAddresses.length === 0 && prefill?.addressLine ? addressOf({ ...emptyContact, ...prefill }) : null,
  );
  // Where "Edit plan" sends the customer back to — the flow that actually wrote
  // WIZARD_STORAGE_KEY, not always the full wizard.
  const [origin, setOrigin] = useState<WizardOrigin>(plan ? "renew" : handoff ? handoff.origin : asWizardOrigin(storedOrigin));
  const reduce = useReducedMotion();
  // Stripe.js loads while the customer is still on the address step, so the wallet button is ready on Pay.
  useWarmStripe(cardContext?.publishableKey);
  const [cardDialog, setCardDialog] = useState(false);
  // Desktop (lg) puts Savings beside the order card; phones (below sm) pay from the bottom bar.
  const wide = useMinWidth(1024);
  const phone = !useMinWidth(640);
  const prevStep = useRef(step);
  // The card payment placed for these exact inputs. A retry reuses it; any input change drops it
  // (the server re-checks the match too, this just avoids sending a stale id).
  const placed = useRef<{ paymentPublicId: string; deploymentId: string } | null>(null);
  const purchasePixelFired = useRef(false);
  /** Full charged total (incl. tax / card surcharge) for the Stripe Purchase pixel. */
  const paidTotalRef = useRef<number | null>(null);
  useEffect(() => {
    placed.current = null;
  }, [selections, appliedCodes, appliedCoins, paymentMethodId, contact, addressPublicId]);

  // Fire once the cart is priced so Meta gets value on InitiateCheckout (AddToCart / Purchase already send it).
  const checkoutPixelFired = useRef(false);
  useEffect(() => {
    if (!result || checkoutPixelFired.current) return;
    checkoutPixelFired.current = true;
    const eventId = crypto.randomUUID();
    const params = {
      value: result.total,
      currency,
      ...(selections?.planKey ? { content_ids: [selections.planKey], content_type: "product" } : {}),
      num_items: 1,
    };
    trackMeta("InitiateCheckout", params, eventId);
    void sendMetaClientEvent({
      eventName: "InitiateCheckout",
      eventId,
      eventSourceUrl: window.location.href,
      site: pageSite(),
      customData: params,
    });
    gtagEvent("begin_checkout", {
      value: result.total,
      currency,
      ...(selections?.planKey
        ? { items: [{ item_id: selections.planKey, quantity: 1 }] }
        : {}),
    });
  }, [result, selections?.planKey]);

  // e-Transfer: order_submitted at proof submit (same event_id as claim CAPI). Purchase waits for verify.
  // Card uses PaidSwitch below for Purchase after Stripe settles.
  useEffect(() => {
    if (!etransferDone || !etransfer || purchasePixelFired.current) return;
    purchasePixelFired.current = true;
    const value = etransfer.receipt.total / 100;
    const eventId = orderSubmittedEventId(etransfer.paymentPublicId);
    trackMetaCustom(
      "order_submitted",
      {
        value,
        currency,
        ...(selections?.planKey ? { content_ids: [selections.planKey], content_type: "product" } : {}),
        num_items: 1,
      },
      eventId,
    );
    gtagEvent("order_submitted", {
      transaction_id: etransfer.paymentPublicId,
      value,
      currency,
      payment_type: "etransfer",
    });
  }, [etransferDone, etransfer, selections?.planKey]);

  useEffect(() => {
    if (prevStep.current !== step) window.scrollTo({ top: 0 });
    prevStep.current = step;
  }, [step]);

  const refreshPriceInner = async (
    s: WizardSelections,
    codes: string[] | undefined,
    methodId: string | null,
    coins?: number,
    postalCode = contact.postalCode,
    addr: { addressLine?: string; city?: string } = contact,
  ) => {
    // Postal code drives province sales tax, so the receipt must be re-priced
    // with it — otherwise the preview total would omit tax the order charges.
    const r = await reprice(s, codes?.length ? codes : undefined, s.planKey ?? undefined, methodId, coins, postalCode || undefined, addr.addressLine || undefined, addr.city || undefined);
    if ("error" in r) {
      setPriceError(r.error);
      throw new UnpriceableCart(r.error);
    }
    setPriceError(null);
    setResult(r.pricing);
    setApplied(r.appliedCoupons);
    setPaymentMethods(r.paymentMethods);
    setCoinBalance(r.coinBalance);
    setCoinsToEarn(r.coinsToEarn);
    setCoinCap(r.coinCap);
    setCoinsApplied(r.coinsApplied ?? null);
    // Auto-pick the first enabled method when none chosen yet.
    if (!methodId && r.paymentMethods.length > 0) {
      // Card is the default when it can be paid in place.
      const first = r.paymentMethods.find((m) => m.id === "stripe" && cardContext?.publishableKey) ?? r.paymentMethods[0]!;
      setPaymentMethodId(first.id);
      return refreshPriceInner(s, codes, first.id, coins, postalCode, addr);
    }
    return r;
  };

  const [repricing, setRepricing] = useState(0);
  const refreshPrice = async (...args: Parameters<typeof refreshPriceInner>) => {
    setRepricing((n) => n + 1);
    try {
      return await refreshPriceInner(...args);
    } finally {
      setRepricing((n) => n - 1);
    }
  };

  // An unpriceable cart already put its reason in priceError; anything else is a failed read the customer must be able to retry.
  const repriceFailed = (err: unknown) => {
    if (err instanceof UnpriceableCart) return;
    console.error("checkout: reprice failed", err);
    setPriceFailed(true);
  };

  // The page redirects signed-out visitors; this covers a bfcache restore after signing out
  // (Back into a stale checkout). `replace` keeps the checkout out of the history.
  useEffect(() => {
    const guard = () => {
      if (prefill == null) router.replace("/subscribe");
    };
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) guard(); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [router, prefill]);

  useEffect(() => {
    // markPaid clears the wizard storage; once paid, the receipt stays on screen and a re-run of this
    // effect (router identity change) must not read the empty storage as "no selections".
    if (isPaid()) return;
    // Quick renew and the wizard's in-place handoff carry the plan in props: no wizard storage, nothing to redirect for or restore.
    let s: WizardSelections;
    let quoted: string[] = [];
    let quotedCoins = 0;
    if (plan || handoff) {
      s = selections!;
      quoted = handoff?.quoteCodes ?? [];
      quotedCoins = handoff?.quoteCoins ?? 0;
    } else {
      const raw = wizardSession.selectionsRaw();
      if (!raw) { router.replace("/subscribe"); return; }
      if (prefill == null) { router.replace("/subscribe"); return; }
      s = selections ?? seed(raw);
      const storedOriginKey = wizardSession.origin();
      // The catalog dropped something this cart needs (a meal size, a frequency): it can't be
      // priced, so send the customer to the wizard step that asks for it instead of a dead end.
      const blockedAt = catalog ? firstBlockedStep(catalog, s) : null;
      if (blockedAt != null) {
        wizardSession.saveSelections(s);
        wizardSession.saveStep(blockedAt);
        router.replace(originHref(storedOriginKey));
        return;
      }
      // A full page load seeds here: sessionStorage is only readable on the client, after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (!selections) setSelections(s);
      if (storedOriginKey === "renew" || storedOriginKey === "trial") setOrigin(storedOriginKey);
      setPlanSteps(parsePlanSteps(wizardSession.planStepsRaw()));
      // Codes from a staff estimate or promo link go in with the first price; a code that doesn't land (expired,
      // used, beaten by a better one) is dropped and named, so the total shown is the one charged.
      ({ codes: quoted, coins: quotedCoins } = wizardSession.quote());
    }
    // Coins the customer agreed to on the estimate: tried with the first price, dropped if refused.
    refreshPrice(s, quoted, null, quotedCoins || undefined).then(
      async (r) => {
        let coins = quotedCoins;
        if (coins) {
          wizardSession.clearQuoteCoins();
          coins = r.coinsError ? 0 : (r.coinsApplied?.coins ?? 0);
          setAppliedCoins(coins);
          setCoinsInput(coins ? String(coins) : "");
          setCoinsState(coins ? { status: "applied", message: "Your estimate's coins are applied" } : { status: "error", message: r.coinsError ?? "Your estimate's coins couldn't be applied" });
        }
        if (!quoted.length) {
          if (coins !== quotedCoins) await refreshPrice(s, quoted, null, undefined).catch(repriceFailed);
          return;
        }
        wizardSession.clearQuoteCodes();
        const kept = quoted.filter((c) => r.appliedCoupons.some((a) => a.code.toUpperCase() === c));
        if (kept.length !== quoted.length || coins !== quotedCoins) await refreshPrice(s, kept, null, coins || undefined).catch(repriceFailed);
        setAppliedCodes(kept);
        const dropped = quoted.filter((c) => !kept.includes(c));
        // Name why, not just that: "Add $40.00 more…" tells the customer how to still get the code.
        const why = (c: string) => r.couponErrors?.find((e) => e.code.toUpperCase() === c)?.error ?? r.couponsNotApplied?.find((n) => n.code.toUpperCase() === c)?.reason;
        setCouponState(dropped.length
          ? { status: "error", message: dropped.map((c) => (why(c) ? `${c}: ${why(c)}` : `${c} couldn't be applied to this plan`)).join(" ") }
          : { status: "applied", message: `${kept.join(", ")} ${kept.length > 1 ? "are" : "is"} applied` });
      },
      (err) => {
        if (err instanceof UnpriceableCart) { setResult(null); return; }
        // A tab left open across a deploy fails here too; StaleDeployReloader already prompts for the reload.
        setResult(null);
        setPriceFailed(true);
      },
    );
    // The default saved address is checked against our zones straight away, like a picked one.
    // The first price above already used its postal code, so no second re-price.
    if (defaultAddress) void checkPostal(defaultAddress.postalCode, false, defaultAddress);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const checkPostal = async (postalCode = contact.postalCode, withPrice = true, addr: { addressLine?: string; city?: string } = contact) => {
    if (!postalCode.trim()) return;
    const res = await validatePostal(postalCode);
    setZone(res.served ? { served: true, name: res.zone!.name, slotWindow: res.zone!.slotWindow } : { served: false });
    // A served address fixes the province, so the total shown from here on includes its tax.
    if (res.served && withPrice && selections) {
      void refreshPrice(selections, appliedCodes, paymentMethodId, appliedCoins || undefined, postalCode, addr).catch(repriceFailed);
    }
  };

  const set = (patch: Partial<Contact>) => {
    setContact((c) => ({ ...c, ...patch }));
    // A complete postal code — typed or filled from a picked address suggestion — is checked against our zones right away.
    if (patch.postalCode != null && isFullPostalCode(patch.postalCode)) void checkPostal(patch.postalCode);
  };

  const pickAddress = (a: SavedAddress | null) => {
    setAddressPublicId(a?.publicId ?? null);
    // Drop-off belongs to the address: a saved one brings its own (and its charge), or none.
    if (a) handleDropOffChange(validDropOff(dropOff, addressDropOffs[a.publicId]));
    const next = a ? addressFields(a) : (draft ?? newAddress());
    setContact((c) => ({ ...c, ...next }));
    setZone(null);
    if (next.postalCode) void checkPostal(next.postalCode, true, next);
  };

  const closeEditor = () => {
    setEditor(null);
    setEditingSaved(null);
  };

  const saveEditor = async () => {
    if (!editor) return;
    if (editingSaved) {
      const current = addresses.find((a) => a.publicId === editingSaved);
      setSavingEdit(true);
      try {
        // Same action as Account → Address, so the change is saved to the account, zone-checked server-side.
        const r = await updateSavedAddress(editingSaved, { ...editor, label: current?.label ?? null });
        if ("error" in r) return void toast.error(r.error);
        const { ok: _ok, message: _message, ...saved } = r;
        setAddresses((list) => list.map((a) => (a.publicId === saved.publicId ? saved : a)));
        // Not pickAddress: that reloads the address's stored drop-off and would drop a place picked on this visit.
        const next = addressFields(saved);
        setContact((c) => ({ ...c, ...next }));
        setZone(null);
        if (next.postalCode) void checkPostal(next.postalCode, true, next);
        closeEditor();
      } catch {
        toast.error("Could not save the address. Try again.");
      } finally {
        setSavingEdit(false);
      }
      return;
    }
    setDraft(editor);
    setAddressPublicId(null);
    setContact((c) => ({ ...c, ...editor }));
    setZone(null);
    void checkPostal(editor.postalCode, true, editor);
    closeEditor();
  };

  const joinWaitlist = async () => {
    try {
      const res = await createWebsiteInquiry({
        fullName: contact.fullName,
        phone: contact.phone,
        email: contact.email,
        postalCode: contact.postalCode,
        captchaToken: await getCaptchaToken(),
      }, { detailsSource: "waitlist" });
      if ("error" in res) return toast.error(res.error);
      setWaitlisted(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not join the waitlist.");
    }
  };

  const applyCoupon = async (picked?: string, methodId: string | null = paymentMethodId) => {
    if (!selections) return;
    if (picked) setCouponCode(picked);
    const code = (picked ?? couponCode).trim().toUpperCase();
    if (!code) {
      setCouponState({ status: "idle" });
      return;
    }
    if (appliedCodes.includes(code)) {
      setCouponState({ status: "applied", message: "That code is already applied" });
      return;
    }
    setCouponState({ status: "checking" });
    const tried = [...appliedCodes, code];
    const r = await refreshPrice(selections, tried, methodId, appliedCoins || undefined);
    const refusal = r.couponErrors ? r.couponErrors.find((e) => e.code === code) : r.couponError ? { error: r.couponError, errorCode: r.couponErrorCode } : undefined;
    const error = refusal?.error;
    // A refused code, or one a better combination beat, is not kept: price again without it
    // so the total on screen is what the order will charge.
    const left = r.couponsNotApplied?.find((n) => n.code.toUpperCase() === code)?.reason;
    const inSet = r.appliedCoupons.some((c) => c.code.toUpperCase() === code);
    if (error || !inSet) {
      await refreshPrice(selections, appliedCodes, methodId, appliedCoins || undefined);
      setCouponState(error ? { status: "error", message: error, errorCode: refusal?.errorCode } : { status: "applied", message: left ?? "A better discount is already applied" });
      return;
    }
    setAppliedCodes(tried);
    setCouponCode("");
    setCouponState({ status: "idle" });
  };

  // Offer every listed code at once; the server keeps the best combination, and anything it
  // left out is dropped so the codes shown are the ones the order will use.
  const applyAllCoupons = async (codes: string[]) => {
    if (!selections) return;
    const tried = [...appliedCodes, ...codes.map((c) => c.toUpperCase()).filter((c) => !appliedCodes.includes(c))];
    setCouponState({ status: "checking" });
    const r = await refreshPrice(selections, tried, paymentMethodId, appliedCoins || undefined);
    const kept = tried.filter((c) => r.appliedCoupons.some((a) => a.code.toUpperCase() === c));
    if (kept.length !== tried.length) await refreshPrice(selections, kept, paymentMethodId, appliedCoins || undefined);
    setAppliedCodes(kept);
    const added = kept.length - appliedCodes.filter((c) => kept.includes(c)).length;
    const refused = r.couponErrors?.[0];
    setCouponState(added > 0
      ? { status: "idle" }
      : refused
        ? { status: "error", message: `${refused.code}: ${refused.error}` }
        : { status: "applied", message: "None of these coupons lowers this order" });
  };

  const removeCoupon = async (code: string) => {
    if (!selections) return;
    const next = appliedCodes.filter((c) => c !== code.toUpperCase());
    setAppliedCodes(next);
    setCouponState({ status: "idle" });
    await refreshPrice(selections, next, paymentMethodId, appliedCoins || undefined);
  };

  const removeCoins = async () => {
    if (!selections) return;
    setCoinsInput("");
    setAppliedCoins(0);
    setCoinsState({ status: "idle" });
    await refreshPrice(selections, appliedCodes, paymentMethodId, undefined);
  };

  const applyCoins = async () => {
    if (!selections) return;
    const requested = Number(coinsInput.trim());
    if (!coinsInput.trim() || !Number.isFinite(requested) || requested <= 0) {
      setAppliedCoins(0);
      setCoinsState({ status: "idle" });
      await refreshPrice(selections, appliedCodes, paymentMethodId, undefined);
      return;
    }
    setCoinsState({ status: "checking" });
    const r = await refreshPrice(selections, appliedCodes, paymentMethodId, requested);
    if (r.coinsError) {
      setAppliedCoins(0);
      setCoinsState({ status: "error", message: r.coinsError });
      return;
    }
    setAppliedCoins(requested);
    setCoinsState({ status: "applied", message: "Coins applied" });
  };

  const choose = (choice: string) => {
    if (choice === "stripe") setCardDialog(true);
    if (choice !== paymentMethodId) void selectMethod(choice);
  };

  const selectMethod = async (id: string) => {
    if (!selections) return;
    setPaymentMethodId(id);
    let r = await refreshPrice(selections, appliedCodes, id, appliedCoins || undefined);
    // A code tied to another payment method drops out here; say so rather than letting it vanish.
    const refused = (r.couponErrors ?? []).filter((e) => appliedCodes.includes(e.code));
    if (refused.length) {
      const keep = appliedCodes.filter((c) => !refused.some((e) => e.code === c));
      setAppliedCodes(keep);
      r = await refreshPrice(selections, keep, id, appliedCoins || undefined);
      setCouponState({ status: "error", message: `${refused.map((e) => e.code).join(", ")} removed: ${refused[0]!.error.toLowerCase()}` });
    }
    // Meta AddPaymentInfo when the customer picks Stripe or e-Transfer (full priced total).
    const pricedTotal = r && !("error" in r) ? r.pricing.total : null;
    if ((id === "stripe" || id === "etransfer") && pricedTotal != null) {
      const eventId = crypto.randomUUID();
      const params = {
        value: pricedTotal,
        currency,
        content_name: id,
        ...(selections.planKey ? { content_ids: [selections.planKey], content_type: "product" } : {}),
        num_items: 1,
      };
      trackMeta("AddPaymentInfo", params, eventId);
      void sendMetaClientEvent({
        eventName: "AddPaymentInfo",
        eventId,
        eventSourceUrl: window.location.href,
        site: pageSite(),
        customData: params,
      });
      gtagEvent("add_payment_info", {
        value: pricedTotal,
        currency,
        payment_type: id,
      });
    }
  };

  const handleAddressTagSelect = (tagId: string) => {
    if (!selections) return;
    const next = { ...selections, addressTagId: tagId === selections.addressTagId ? null : tagId };
    setSelections(next);
    void refreshPrice(next, appliedCodes, paymentMethodId, appliedCoins || undefined);
  };

  function handleDropOffChange(value: DropOffValue) {
    if (!selections) return;
    const current = selections.deliveryStrategyIds ?? [];
    const same = value.tagId === (selections.deliveryTagId ?? null)
      && value.strategyIds.length === current.length && value.strategyIds.every((p) => current.includes(p));
    if (same) return;
    const next = { ...selections, deliveryTagId: value.tagId, deliveryStrategyIds: value.strategyIds };
    setSelections(next);
    void refreshPrice(next, appliedCodes, paymentMethodId, appliedCoins || undefined);
  }

  const confirm = async () => {
    if (!selections) return;
    if (paymentMethods.length > 0 && !paymentMethodId) {
      toast.error("Choose a payment method");
      return;
    }
    setSubmitting(true);
    try {
      const submit = (captchaToken?: string | null) =>
        confirmSubscription({
          selections,
          planKey: selections.planKey!,
          contact,
          addressPublicId,
          renewal: lockContact,
          planRenewal: isPlanRenewalCheckout(),
          couponCodes: appliedCodes,
          coins: appliedCoins || undefined,
          paymentMethodId: paymentMethods.length > 0 ? paymentMethodId : null,
          eventSourceUrl: typeof window !== "undefined" ? window.location.href : undefined,
          captchaToken,
        });
      let res = await submit(needsCaptchaToken(zone) ? await getCaptchaToken() : undefined);
      // The server found the address out of zone although the client thought it served: retry once with a token.
      if ("error" in res && res.errorCode === "captcha_required") res = await submit(await getCaptchaToken());
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      wizardSession.clearDraft();
      // Out-of-zone: server created a waitlist inquiry, not an order — show the
      // waitlist confirmation instead of routing to activation.
      if (res.waitlisted) {
        setWaitlisted(true);
        setStep(1);
        return;
      }
      if (paymentMethodId === "etransfer" && result) {
        const total = toCents(result.total);
        setEtransfer({
          paymentPublicId: res.paymentPublicId,
          deploymentId: res.deploymentId,
          receipt: {
            title: meal?.name ?? "Your plan",
            subtitle: baseline ?? null,
            lines: receiptLines({ totalCents: total, taxCents: toCents(result.taxTotal), feeCents: 0 }),
            total,
            orderRef: res.deploymentId,
            paidWith: "e-Transfer",
            paidAt: Date.now(),
          },
        });
        setEtransferOpen(true);
        return;
      }
      router.push(paymentMethodId === "stripe" ? `/me/pay/${res.paymentPublicId}` : `/activate/${res.deploymentId}`, { transitionTypes: ["nav-forward"] });
    } catch (err) {
      toast.error(sanitizeClientError(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (!selections || bouncing) return null;

  const payByCard = async (source: CardSource, acceptSurcharge: boolean) => {
    const pay = (captchaToken?: string | null) =>
      payCheckout({
        selections,
        planKey: selections.planKey!,
        contact,
        addressPublicId,
        renewal: lockContact,
        planRenewal: isPlanRenewalCheckout(),
        couponCodes: appliedCodes,
        coins: appliedCoins || undefined,
        paymentMethodId: "stripe",
        expectedAmountCents: toCents(result!.total),
        paymentPublicId: placed.current?.paymentPublicId ?? null,
        source,
        acceptSurcharge,
        eventSourceUrl: typeof window !== "undefined" ? window.location.href : undefined,
        captchaToken,
      });
    let res = await pay(needsCaptchaToken(zone) ? await getCaptchaToken() : undefined);
    if ("error" in res && res.errorCode === "captcha_required") res = await pay(await getCaptchaToken());
    if ("error" in res) {
      // The server priced differently: show its total so the next Pay sends that one.
      if (res.errorCode === "total_changed") void refreshPrice(selections, appliedCodes, paymentMethodId, appliedCoins || undefined).catch(repriceFailed);
      return { error: res.error };
    }
    placed.current = { paymentPublicId: res.paymentPublicId, deploymentId: res.deploymentId };
    return res.result;
  };
  const cardReceipt = (info: PaidInfo): ReceiptView => {
    const total = info.totalCents ?? toCents(result?.total ?? 0);
    paidTotalRef.current = total / 100;
    const id = placed.current?.deploymentId ?? "";
    return {
      receipt: {
        title: meal?.name ?? "Your plan",
        subtitle: baseline ?? null,
        lines: receiptLines({ totalCents: total, taxCents: toCents(result?.taxTotal ?? 0), feeCents: info.feeCents }),
        total,
        orderRef: id,
        paidWith: info.paidWith,
        paidAt: Date.now(),
      },
    };
  };
  const settledCard = () => { if (placed.current) markPaid(placed.current.deploymentId); };

  // A signed-in customer's name and email are their account's, changed from Account
  // and not here. confirmSubscription re-takes both from the session regardless, so
  // this is the visible half, not the guarantee. Phone and address stay editable
  // (this order only). The page only renders for a signed-in customer.
  const lockContact = prefill != null;
  const meal = catalog?.mealSizes.find((m) => m.publicId === selections.mealSizeId);
  const baseline = catalog?.plans.find((p) => p.key === selections.planKey)?.name;
  const meals = catalog ? mealCheckoutFacts(catalog, selections, wizardSession.dishNames()) : null;
  const freq = catalog?.frequencies.find((f) => f.key === selections.frequencyKey);
  // The frequency name already spells out its days; the eating-day pills show the chosen ones.
  const deliveryType = selections.trialDays != null
    ? meals ? `Trial · ${meals.total(selections.trialDays)}` : `Trial · ${selections.trialDays} ${selections.trialDays === 1 ? "day" : "days"}`
    : (freq?.name ?? null);
  const editHref = originHref(origin);

  const phoneValid = phoneSchema().safeParse(contact.phone.trim()).success;
  const emailValid = emailSchema.safeParse(contact.email.trim()).success;
  const first = plan ? 0 : 1;
  const goBack = () => (step > first ? setStep((step - 1) as 0 | 1 | 2) : handoff ? handoff.onEditPlan() : router.push(plan ? "/me" : editHref, { transitionTypes: ["nav-back"] }));
  const backLabel = "Back";
  // Quick renew keeps the plan on this page; the wizard's flows leave for their own route.
  const editPlan = () => {
    if (handoff) return handoff.onEditPlan();
    if (!plan) return router.push(editHref, { transitionTypes: ["nav-back"] });
    setSummaryOpen(false);
    setStep(0);
  };
  const shown = plan && step === 0 ? plan.price : result;
  const continuePlan = () => {
    setSelections(selections);
    setStep(1);
    // Same as Continue to payment: the plan changed, so the price (and the payment methods) follow it.
    void refreshPrice(selections, appliedCodes, paymentMethodId, appliedCoins || undefined)
      .then(() => setPriceFailed(false), () => setPriceFailed(true));
  };
  const step1Reason = !contact.fullName.trim() ? "Add your name in Account to continue."
    : !emailValid ? "Add an email in Account to continue."
    : !contact.postalCode ? "Add your delivery address to continue."
    : !isFullPostalCode(contact.postalCode) ? "Enter your full postal code, like M5V 2T6."
    : zone != null && !zone.served ? "We don't deliver to this postal code yet. Join the waitlist above."
    : !phoneValid ? "Add your phone number to continue."
    : null;
  const selectedMethod = paymentMethods.find((m) => m.id === paymentMethodId) ?? null;
  const cardOn = cardContext?.publishableKey != null && result != null;
  const payWithCard = cardOn && paymentMethodId === "stripe";
  const realPayments = paymentMethods.length > 0;
  // Simulated payment is local-only; in prod an empty list just means not loaded yet
  // (the page shows a sorry screen when no rail is enabled at all).
  const simulated = !realPayments && result != null && process.env.NODE_ENV !== "production";
  const payReason = realPayments ? (paymentMethodId ? null : "Choose a payment method to confirm.")
    : simulated ? null
    : priceError ? `${priceError}. Tap Back to fix it.`
    : priceFailed ? "Couldn't load payment options. Tap Retry."
    : "Loading payment options…";
  // Reload, not re-call: after a deploy the same stale Server Action id fails every time.
  const retryPrice = () => window.location.reload();
  const actionReason = step === 0 ? null : step === 1 ? step1Reason : payReason;
  const addressLine = oneLine(contact);
  // Pay step only: step 1 is where these are edited, so the order card would just repeat them there.
  const deliverTo = step === 2 && addressLine
    ? {
        address: addressLine,
        window: zone?.slotWindow ?? null,
        phone: formatPhoneNumberIntl(contact.phone) || contact.phone || null,
        onChange: () => { setSummaryOpen(false); setStep(1); },
      }
    : undefined;
  // Drop-off belongs to the picked address, so it renders under that address, not in its own section.
  const hasDropOffChoices = Boolean(catalog?.deliveryCharges && (catalog.deliveryCharges.addressTags.length > 0 || dropOff.groups.length > 0));
  const dropOffChoices = catalog?.deliveryCharges && (
    <div className="grid grid-cols-1 gap-5" data-testid="delivery-charge-options">
      {catalog.deliveryCharges.addressTags.length > 0 && (
        <div className="grid grid-cols-1 gap-2">
          <p className="text-subhead font-semibold">Address type</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Address type">
            {catalog.deliveryCharges.addressTags.map((tag) => {
              const on = selections.addressTagId === tag.id;
              return (
                <PillToggle key={tag.id} role="radio" aria-checked={on} on={on} onClick={() => handleAddressTagSelect(tag.id)} className="h-10 flex-none gap-1.5 px-4 text-sm sm:text-sm">
                  {tag.name}
                  <span className="text-caption font-medium opacity-75">{formatChargeHint(tag, money)}</span>
                </PillToggle>
              );
            })}
          </div>
        </div>
      )}
      <DropOffPicker catalog={dropOff} value={{ tagId: selections.deliveryTagId ?? null, strategyIds: selections.deliveryStrategyIds ?? [] }} onChange={handleDropOffChange} />
    </div>
  );
  // A trial stores its picked days in eatingDays too; that isn't a weekly rate.
  const perWeek = selections.trialDays == null ? (selections.eatingDays?.length ?? 0) : 0;
  const start = startLabel(selections.startDate);
  const lastTiffin = lastTiffinByCategory[catalog?.plans.find((p) => p.key === selections.planKey)?.foodCategory ?? ""] ?? null;
  const startNote = start && lastTiffin && selections.startDate > lastTiffin
    ? `Current plan ends ${startLabel(lastTiffin)}.`
    : null;

  const sign = plan || handoff ? dir : step === 2 ? 1 : -1;
  const slide = reduce ? 0 : 24;
  const spring = reduce ? { duration: 0.15 } : { type: "spring" as const, bounce: 0, duration: 0.4 };
  const reveal = { initial: { opacity: 0, y: reduce ? 0 : 8 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 }, transition: spring };

  const summary = (plain = false) => (
    <OrderSummary plain={plain} selections={selections} result={shown} mealName={meal?.name} addons={pickedAddons(catalog, selections)} baseline={baseline} deliveryType={deliveryType} startNote={startNote} editHref={editHref} onEdit={plan || handoff ? editPlan : undefined} deliverTo={deliverTo} meals={meals ?? undefined} />
  );

  const cardPay = <CardPay dialogOpen={cardDialog} onDialogOpenChange={setCardDialog} trust={false} />;
  const savingsSection = (
      <section aria-labelledby="co-savings">
        <h2 id="co-savings" className={H}>Savings</h2>
        <div className="c-glass-card mt-3 divide-y divide-border overflow-hidden rounded-3xl">
          <AnimatePresence initial={false}>
            {applied.map((c) => (
              <m.div key={c.code} {...reveal} className="flex min-h-16 items-center gap-3 px-4 py-3">
                <RowIcon tone="save"><Tag aria-hidden className="size-[18px]" /></RowIcon>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-subhead font-semibold tracking-[0.04em] uppercase">{c.code}</p>
                  <p className="text-muted-foreground truncate text-footnote">{c.auto ? "Applied automatically" : c.name}</p>
                </div>
                <span className="nums shrink-0 text-subhead font-semibold text-emerald-700 dark:text-emerald-400">−{money(c.amount)}</span>
                {!c.auto && (
                  <button type="button" onClick={() => void removeCoupon(c.code)} aria-label={`Remove coupon ${c.code}`} className="text-muted-foreground -mr-2 grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-muted active:scale-[0.94] motion-reduce:active:scale-100">
                    <X aria-hidden className="size-[18px]" />
                  </button>
                )}
              </m.div>
            ))}
            {coinsApplied && (
              <m.div key="coins" {...reveal} className="flex min-h-16 items-center gap-3 px-4 py-3">
                <RowIcon tone="save"><Coins aria-hidden className="size-[18px]" /></RowIcon>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-subhead font-semibold">Coins</p>
                  <p className="nums text-muted-foreground truncate text-footnote">{coinsApplied.coins} coins used</p>
                </div>
                <span className="nums shrink-0 text-subhead font-semibold text-emerald-700 dark:text-emerald-400">−{money(coinsApplied.amount)}</span>
                <button type="button" onClick={() => void removeCoins()} aria-label="Remove coins" className="text-muted-foreground -mr-2 grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-muted active:scale-[0.94] motion-reduce:active:scale-100">
                  <X aria-hidden className="size-[18px]" />
                </button>
              </m.div>
            )}
          </AnimatePresence>
          <CouponEntry
            value={couponCode}
            onChange={(v) => { setCouponCode(v); if (couponState.status !== "idle") setCouponState({ status: "idle" }); }}
            onApply={() => applyCoupon()}
            state={couponState}
            reveal={reveal}
            suggestions={suggestedCoupons.filter((c) => !applied.some((a) => a.code.toUpperCase() === c.code.toUpperCase()))}
            onPick={(code) => void applyCoupon(code)}
            onApplyAll={(codes) => void applyAllCoupons(codes)}
            appliedCount={applied.length}
            onSwitchMethod={async (id, code) => { await selectMethod(id); await applyCoupon(code, id); }}
            methodName={(id) => (id === "stripe" ? "Card" : paymentMethods.find((m) => m.id === id)?.label ?? id)}
          />
          {referralGift ? <ReferralGift from={referralGift.from} figure={referralGift.figure} /> : null}
          {/* Checkout is signed-in only; a null balance means the price load failed, not a guest. */}
          {coinBalance == null || coinBalance === 0 ? null : (
            <div className="px-4 py-3.5">
              <div className="flex items-center gap-3">
                <RowIcon tone="wash"><Coins aria-hidden className="size-[18px]" /></RowIcon>
                <div className="min-w-0 flex-1">
                  <Label htmlFor="coins" className="text-subhead !font-semibold">Use coins</Label>
                  <p className="text-muted-foreground mt-1 text-footnote text-pretty">
                    <span className="nums">{`${coinBalance} available`}</span>
                    {coinCap && coinBalance > 0 && (coinCap.maxCoins > 0 ? <> · up to <span className="nums">{coinCap.maxCoins}</span> on this order</> : " · can't be used on this order")}
                  </p>
                </div>
              </div>
              {coinCap?.message && coinBalance > 0 && <p className="text-muted-foreground mt-2 pl-12 text-xs text-pretty">{coinCap.message}</p>}
              {coinBalance > 0 && <ApplyField
                id="coins"
                className="mt-3"
                value={coinsInput}
                placeholder="0"
                inputMode="numeric"
                applyLabel="Apply coins"
                onChange={(v) => { setCoinsInput(v); if (coinsState.status !== "idle") setCoinsState({ status: "idle" }); }}
                onApply={applyCoins}
                state={coinsState}
                extra={coinCap && Math.min(coinBalance, coinCap.maxCoins) > 0 ? (
                  <button
                    type="button"
                    onClick={() => { setCoinsInput(String(Math.min(coinBalance, coinCap.maxCoins))); setCoinsState({ status: "idle" }); }}
                    className="text-primary h-9 shrink-0 rounded-full px-3 text-footnote font-semibold transition-colors hover:bg-(--primary-wash)"
                  >
                    Max
                  </button>
                ) : null}
              />}
            </div>
          )}
        </div>
      </section>
  );

  const payStepBody = (
    <div className="space-y-10">
      <section aria-labelledby="co-pay">
        <h2 id="co-pay" className={H}>Pay with</h2>
        {realPayments ? (
          <div className="mt-3 flex flex-col gap-3">
            <PaymentMethodCards
              methods={paymentMethods}
              value={paymentMethodId ?? ""}
              onChange={choose}
              labelledBy="co-pay"
              feeNote={cardContext?.feeNote}
            />
            {/* Below the cards: its slot can't push them around while Stripe loads. */}
            {/* Outside the cards: the copy button can't nest inside a label. */}
            <AnimatePresence initial={false}>
              {selectedMethod && (selectedMethod.payeeHandle || selectedMethod.instructions) && (
                <m.div key={selectedMethod.id} {...reveal} className="px-4">
                  <PaymentInstructions payeeHandle={selectedMethod.payeeHandle} instructions={selectedMethod.instructions} />
                </m.div>
              )}
            </AnimatePresence>
          </div>
        ) : (
          simulated ? (
            <p className="text-muted-foreground mt-3 text-sm">Simulated, no real charge (local only).</p>
          ) : priceError ? (
            <div role="alert" className="mt-3 flex items-center justify-between gap-3">
              <p className="text-destructive text-sm text-pretty">{priceError}</p>
              <Button pill variant="quiet" className="!min-h-11 !shrink-0 !px-5" onClick={editPlan}>Back</Button>
            </div>
          ) : priceFailed ? (
            <div role="alert" className="mt-3 flex items-center justify-between gap-3">
              <p className="text-destructive text-sm">Couldn&apos;t load payment options.</p>
              <Button pill variant="quiet" className="!min-h-11 !px-5" onClick={retryPrice}>Retry</Button>
            </div>
          ) : (
            <p className="text-muted-foreground mt-3 text-sm">Loading payment options…</p>
          )
        )}
        {/* Footnotes sit under the group at its row inset, like iOS section footers. The Stripe one lives here, by
            the choice it reassures, instead of adding a row to the bottom bar. */}
        {payWithCard && (
          <p className="text-muted-foreground mt-2 flex items-start gap-2 px-4 text-footnote text-pretty">
            <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
            Card and wallet payments are processed securely by Stripe.
          </p>
        )}
        {selectedMethod && !payWithCard && (
          <p className="text-muted-foreground mt-2 flex items-start gap-2 px-4 text-footnote text-pretty">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
            Your plan is reserved now. Deliveries start once we confirm payment{selectedMethod.id === "etransfer" ? ", usually within a business day" : ""}.
          </p>
        )}
        {coinsToEarn ? (
          <p className="text-muted-foreground mt-2 flex items-start gap-2 px-4 text-footnote text-pretty">
            <Coins aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--primary-text,var(--primary))]" />
            <span>You&apos;ll earn ~<span className="nums font-semibold text-foreground">{coinsToEarn}</span> coins when this order is paid</span>
          </p>
        ) : null}
      </section>

      {!wide && savingsSection}

    </div>
  );

  const page = (
    <div className="pb-[calc(var(--bottom-bar-h,7rem)+1rem)] sm:pb-10">
      <SubscribeChrome
        closeHref={closeHref}
        onBack={goBack}
        backLabel={backLabel}
        stepTag={step === 0 ? "Renew" : CHECKOUT_STEPS[step]}
        trailing={step === 0 ? plan?.trailing : undefined}
        brand={meals ? <HealthBrandLink href={closeHref} /> : undefined}
      />

      <div className="grid grid-cols-1 gap-10 md:grid-cols-[minmax(0,1fr)_340px] md:items-start lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-14">
        <div className="min-w-0">
          <Progress steps={CHECKOUT_STEPS} current={step} planParts={planSteps.length} planNames={planSteps} />

          {/* Arriving from the plan builder the Delivery body slides in, as Plan → Delivery does on quick renew. */}
          <AnimatePresence mode="popLayout" initial={!!handoff} custom={sign}>
            <m.div
              key={step}
              initial={{ opacity: 0, x: slide * sign }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -slide * sign }}
              transition={spring}
            >
              <h1 className="mb-6 text-large-title leading-[1.06] font-bold tracking-[-0.03em] text-balance sm:text-large-title">{TITLES[step]}</h1>

              {/* Payment only: on Delivery the header's total chip opens the same summary, and the card would push
                  the phone row below the fold. */}
              {step !== 2 ? null : <OrderGlance
                title={meal?.name ?? "Your plan"}
                baseline={baseline}
                meta={(meals
                  ? [result ? meals.total(result.tiffinCount) : null, meals.perWeek, start ? `Starts ${start}` : null]
                  : [result ? `${result.tiffinCount} tiffins` : null, perWeek ? `${perWeek} a week` : null, start ? `Starts ${start}` : null]
                ).filter(Boolean).join(" · ")}
                address={deliverTo?.address}
                total={result?.total}
                saved={result?.adjustments.reduce((n, a) => n + a.amount, 0)}
                onOpen={() => setSummaryOpen(true)}
              />}
              {step === 2 && startNote && <p className="text-muted-foreground -mt-3 mb-6 px-4 text-footnote text-pretty">{startNote}</p>}

              {step === 0 ? plan?.body : step === 1 ? (
                <div className="space-y-8">
                  <section aria-labelledby="co-address">
                    <h2 id="co-address" className={H}>Deliver to</h2>
                    <div className="mt-3 grid grid-cols-1 gap-2.5">
                      <CheckoutAddressPicker
                        addresses={addresses}
                        onEditSaved={(a) => { setEditingSaved(a.publicId); setEditor({ ...EMPTY_ADDRESS, ...addressFields(a) } as AddressDraft); }}
                        value={addressPublicId}
                        onPick={pickAddress}
                        draft={draft ? oneLine(draft) : null}
                        draftFromAccount={draft != null && prefill?.addressLine === draft.addressLine && prefill?.postalCode === draft.postalCode}
                        onAdd={() => setEditor(newAddress())}
                        onEditDraft={() => setEditor(draft ?? newAddress())}
                        dropOff={dropOff}
                        dropOffs={addressDropOffs}
                        selectedExtra={hasDropOffChoices ? dropOffChoices : null}
                      />
                      <div aria-live="polite" className="grid gap-2 empty:hidden">
                        {zone?.served && !waitlisted && (
                          // The same notice bar as the builder's "Delivering to" line.
                          <m.div key="served" {...reveal}>
                            <InfoBar role="status" tint="green" icon={<MapPin />}>
                              <span className="min-w-0">Delivering to <strong className="font-semibold">{zone.name}</strong>{zone.slotWindow ? <span className="text-muted-foreground">, {zone.slotWindow}</span> : null}</span>
                            </InfoBar>
                          </m.div>
                        )}
                        {zone && !zone.served && !waitlisted && (
                          <m.div key="unserved" {...reveal} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 ${toneClasses("warning").bg}`}>
                            <p className={`text-sm font-medium ${toneClasses("warning").text}`}>We don&apos;t deliver here yet.</p>
                            <Button pill variant="quiet" className="!min-h-11" disabled={!contact.fullName || !phoneValid || !emailValid} onClick={joinWaitlist}>Join waitlist</Button>
                          </m.div>
                        )}
                        {waitlisted && (
                          <StatusBanner tone="success" icon={<Check aria-hidden className="mt-0.5 size-4 shrink-0" />}>
                            You&apos;re on the waitlist. We&apos;ll email you when we reach your area.
                          </StatusBanner>
                        )}
                      </div>
                    </div>
                  </section>

                  <section aria-labelledby="co-contact">
                    <h2 id="co-contact" className={H}>Contact</h2>
                    {/* One grouped card, like iOS Settings: who you are, then the phone row under a hairline. */}
                    <div className="c-glass-card mt-3 divide-y divide-border overflow-hidden rounded-3xl">
                      <div className="flex items-center gap-3.5 px-4 py-3">
                        <span aria-hidden className="bg-primary/15 text-primary flex size-10 shrink-0 items-center justify-center rounded-full text-subhead font-bold">
                          {(contact.fullName.trim()[0] ?? "?").toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-callout font-semibold tracking-[-0.01em]">{contact.fullName || "Name not set"}</span>
                          <span className="text-muted-foreground block truncate text-footnote">{contact.email}</span>
                        </span>
                      </div>
                      <div className="px-3 py-3">
                        <label htmlFor="phone" className="sr-only">Phone</label>
                        <div className={PHONE}>
                          <PhoneInput countrySelectComponent={PhoneCountrySheet} id="phone" autoComplete="tel" inputMode="tel" aria-required aria-describedby="phone-hint" placeholder="Phone" value={contact.phone} onChange={(v) => set({ phone: v ?? "" })} defaultCountry={defaultCountry} />
                        </div>
                      </div>
                    </div>
                    {contact.phone.trim() && !phoneValid
                      ? <p role="alert" className="text-destructive mt-2 px-4 text-footnote">Enter a valid phone number</p>
                      : <p id="phone-hint" className="text-muted-foreground mt-2 px-4 text-footnote">Phone for delivery updates. Saved to your account.</p>}
                  </section>
                </div>
              ) : payStepBody}
            </m.div>
          </AnimatePresence>

          {/* Card step: wallet and card action live here at every width, like Continue on the Delivery step. */}
          <BottomBar
            note={step === 2 ? (payWithCard && phone && result ? undefined : (actionReason ?? undefined)) : (actionReason ?? mealNote(catalog, selections))}
            className="sm:sticky sm:mt-8 sm:px-0"
          >
            {step === 2 && payWithCard ? (
              // Wallet full width above one row: Back left, Pay right (as Continue on the Delivery step).
              <div className="flex w-full flex-col gap-2">
                <div className="min-h-[50px]"><ExpressPay height={50} /></div>
                <div className="flex items-start gap-2">
                  <Button variant="quiet" size="lg" className="w-28 shrink-0" onClick={goBack}>{backLabel}</Button>
                  <div className="min-w-0 flex-1 sm:ml-auto sm:w-60 sm:flex-none">{cardPay}</div>
                </div>
                <SavedCardNotice />
              </div>
            ) : (
              <Button variant="quiet" size="lg" className="w-28 shrink-0" onClick={goBack}>{backLabel}</Button>
            )}
            {step === 0 && plan ? (
              <Button variant="primary" size="lg" className="flex-1" disabled={!plan.canContinue} pending={plan.pending} onClick={continuePlan}>Continue to checkout</Button>
            ) : step === 1 ? (
              <Button variant="primary" size="lg" className="flex-1" disabled={step1Reason != null} onClick={() => {
                setStep(2);
                // The address is final now — re-price so tax reflects its province.
                void refreshPrice(selections, appliedCodes, paymentMethodId, appliedCoins || undefined)
                  .then(() => setPriceFailed(false), () => setPriceFailed(true));
              }}>Continue to payment</Button>
            ) : payWithCard ? null : (
              <Button
                variant="primary"
                size="lg"
                className="flex-1"
                pending={submitting}
                disabled={submitting || payReason != null}
                onClick={confirm}
              >
                <span className="whitespace-nowrap">Confirm subscription</span>
                {result && <span className="nums hidden font-medium whitespace-nowrap opacity-85 sm:inline">· {money(result.total)}</span>}
              </Button>
            )}
          </BottomBar>
        </div>

        <aside aria-label="Order summary" className="hidden md:sticky md:top-24 md:flex md:flex-col md:gap-6">
          {summary()}
          {step === 2 && wide && savingsSection}
        </aside>
      </div>

      <Sheet
        open={editor != null}
        onClose={closeEditor}
        title={editingSaved ? "Edit address" : "Delivery address"}
        footer={
          <Button variant="primary" size="lg" className="w-full" pending={savingEdit} disabled={savingEdit || !editor?.addressLine.trim() || !editor?.postalCode.trim()} onClick={() => void saveEditor()}>
            {editingSaved ? "Save address" : "Use this address"}
          </Button>
        }
      >
        {editor && (
          <div className="pb-2">
            <AddressFields
              preset="delivery"
              idPrefix="checkout"
              fields={["addressLine", "addressUnit", "city", "postalCode", "deliveryInstructions"]}
              values={editor}
              onChange={(patch) => setEditor((e) => (e ? { ...e, ...patch } : e))}
              resolveUrl="/api/address/resolve"
            />
          </div>
        )}
      </Sheet>

      <Sheet bottom open={summaryOpen} onClose={() => setSummaryOpen(false)} title="Your order">
        <div className="pb-3">{summary(true)}</div>
      </Sheet>
    </div>
  );
  // The settled state keeps the checkout shell (header, progress, bottom bar); the receipt already carries the order, so no summary column.
  const paidLayout = (kind: "paid" | "processing" | "submitted", receipt: ReactNode, ready: boolean, primary: { label: string; href: string }, secondary?: { label: string; href: string }) => (
    <div className="pb-[calc(var(--bottom-bar-h,7rem)+1rem)] sm:pb-10">
      <SubscribeChrome topBack closeHref="/me/deliveries" onBack={() => router.replace("/me/deliveries")} backLabel="Deliveries" stepTag="Paid" brand={meals ? <HealthBrandLink href="/me/deliveries" /> : undefined} />
      <div className="mx-auto max-w-xl">
        <Progress steps={CHECKOUT_STEPS} current={CHECKOUT_STEPS.length - 1} planParts={planSteps.length} planNames={planSteps} />
        <PaidPage
          kind={kind}
          subtitle={kind === "processing" ? "We'll confirm by email." : kind === "submitted" ? "We'll verify your e-Transfer and email you." : start ? (meals ? `${meals.firstArrives} ${start}.` : `Your first tiffin arrives ${start}.`) : "We've emailed your receipt."}
          receipt={receipt}
          ready={ready}
          primary={primary}
          secondary={secondary}
          barClassName="sm:sticky sm:mt-8 sm:px-0"
        />
      </div>
    </div>
  );
  const withDialog = etransfer && etransferDone ? paidLayout(
    "submitted",
    <ReceiptPrinter currency={currency} timeZone={timeZone} stage="complete" receipt={etransfer.receipt} status="Submitted · we'll verify your e-Transfer" />,
    true,
    { label: "Go to my dashboard", href: "/me" },
  ) : (
    <>
      {page}
      {etransfer && (
        <EtransferDialog
          open={etransferOpen}
          onOpenChange={(open) => {
            setEtransferOpen(open);
            if (!open && proofSent.current) router.replace("/me/deliveries");
          }}
          payment={{
            paymentPublicId: etransfer.paymentPublicId,
            deploymentId: etransfer.deploymentId,
            amount: etransfer.receipt.total / 100,
            payeeHandle: selectedMethod?.payeeHandle ?? null,
            instructions: selectedMethod?.instructions ?? null,
            requireProof: selectedMethod?.requireProof === true,
          }}
          renderSubmitted={() => <EtransferSubmitted deploymentId={etransfer.deploymentId} onSent={() => { markProofSent(); setEtransferDone(true); }} />}
          onClosedWithoutProof={() => {
            toast("You can upload the screenshot later from Finances");
            router.replace(`/activate/${etransfer.deploymentId}`);
          }}
        />
      )}
    </>
  );
  // Mounted for the whole checkout (Stripe needs it for the phone pay bar too); the key never changes, so no remounts.
  return cardContext?.publishableKey ? (
    <CardPayProvider
      // Step 1's phone and address are this order's, so they are the card's billing details too.
      ctx={{ ...cardContext!, prefill: { ...cardContext!.prefill, phone: e164(contact.phone, cardContext!.prefill.address.country) ?? cardContext!.prefill.phone, address: billingAddress(contact, cardContext!.prefill.address.country) } }}
      amountCents={result ? toCents(result.total) : 50}
      disabled={repricing > 0 || result == null}
      onPay={payByCard}
      customerSession={newCustomerSession}
      onPaid={settledCard}
      onProcessing={settledCard}
      receipt={cardReceipt}
      abandon={async () => { if (placed.current) await abandonCard(placed.current.paymentPublicId); }}
      afterAction={async () => {
        const r = placed.current ? await confirmReturn(placed.current.paymentPublicId) : null;
        return r && !("error" in r) && r.paid ? { outcome: "paid" as const, receipt: r.receipt } : { outcome: "processing" as const };
      }}
    >
      <PaidSwitch whenPaid={(v) => {
        if (v.outcome === "paid" && placed.current && !purchasePixelFired.current) {
          purchasePixelFired.current = true;
          const value = paidTotalRef.current ?? result?.total ?? 0;
          const transactionId = placed.current.paymentPublicId;
          trackMeta(
            "Purchase",
            {
              value,
              currency,
              ...(selections?.planKey ? { content_ids: [selections.planKey], content_type: "product" } : {}),
              num_items: 1,
            },
            transactionId,
          );
          gtagEvent("purchase", {
            transaction_id: transactionId,
            value,
            currency,
            payment_type: "stripe",
          });
        }
        return paidLayout(v.outcome === "paid" ? "paid" : "processing", v.receipt, v.ready, v.primary, v.secondary);
      }}>{withDialog}</PaidSwitch>
    </CardPayProvider>
  ) : withDialog;
}

/** Rendered by the dialog once the proof is in: flags the order as paid-for so Back cannot return to checkout, then hands over to the page. */
function EtransferSubmitted({ deploymentId, onSent }: { deploymentId: string; onSent: () => void }) {
  useEffect(() => {
    markPaid(deploymentId);
    onSent();
  }, [deploymentId, onSent]);
  return null;
}

/** Mobile only: what's being ordered, above every step. Taps open the full summary. */
function OrderGlance({ title, baseline, meta, address, total, saved, onOpen }: { title: string; baseline?: string | null; meta: string; address?: string; total?: number; saved?: number; onOpen: () => void }) {
  const money = useFormatMoney();
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      className="c-glass-card mb-8 flex w-full items-center gap-3 rounded-3xl p-4 text-left transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100 md:hidden"
    >
      <span className="min-w-0 flex-1">
        <span className="text-muted-foreground block text-xs font-semibold tracking-[0.02em]">Your order</span>
        <span className="mt-0.5 line-clamp-2 block text-body leading-snug font-semibold tracking-[-0.02em] text-balance">
          {baseline ? `${title} · ${baseline}` : title}
        </span>
        {meta && <span className="text-muted-foreground block truncate text-footnote">{meta}</span>}
        {address && <span className="text-muted-foreground block truncate text-footnote">To {address}</span>}
      </span>
      {total != null && (
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="nums text-body font-bold">{money(total)}</span>
          {saved ? <span className="nums rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400">Saved {money(saved)}</span> : null}
        </span>
      )}
      <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
    </button>
  );
}

type ApplyState = { status: "idle" | "checking" | "applied" | "error"; message?: string; errorCode?: CouponErrorCode };

function RowIcon({ tone = "muted", children }: { tone?: "muted" | "wash" | "save"; children: ReactNode }) {
  const toneCls = tone === "save" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400"
    : tone === "wash" ? "bg-(--primary-wash) text-primary"
    : "bg-muted text-muted-foreground";
  return <span aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-full ${toneCls}`}>{children}</span>;
}

// A collapsed "Add a coupon code" row that opens into one field with Apply inside it,
// so the action never sits off-screen and the row costs one line until it's needed.
function CouponEntry({ value, onChange, onApply, state, reveal, suggestions, onPick, onApplyAll, methodName, appliedCount, onSwitchMethod }: {
  value: string;
  onChange: (v: string) => void;
  onApply: () => void;
  state: ApplyState;
  reveal: object;
  suggestions: AvailableCoupon[];
  onPick: (code: string) => void;
  onApplyAll: (codes: string[]) => void;
  methodName: (id: string) => string;
  appliedCount: number;
  onSwitchMethod: (methodId: string, code: string) => void;
}) {
  const money = useFormatMoney();
  const currency = useAppCurrency();
  const [open, setOpen] = useState(value !== "" || state.status !== "idle");
  const [focusField, setFocusField] = useState(false);
  const lastCount = useRef(appliedCount);
  // A new applied row is the confirmation: fold the entry away.
  useEffect(() => {
    if (appliedCount > lastCount.current) { setOpen(false); setFocusField(false); }
    lastCount.current = appliedCount;
  }, [appliedCount]);
  const typed = value.trim().toUpperCase();
  const gated = state.status === "error" && state.errorCode === "payment_method"
    ? suggestions.find((c) => c.code.toUpperCase() === typed && c.allowedPaymentMethods.length > 0)
    : undefined;
  const gatedMethod = gated?.allowedPaymentMethods[0];
  const errorMessage = state.status === "error"
    ? state.errorCode === "invalid_code" && suggestions.length > 0 ? `${state.message}. Check the spelling, or pick one below.` : state.message
    : undefined;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="coupon-entry"
        onClick={() => { setFocusField(!open); setOpen((o) => !o); }}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-muted"
      >
        <RowIcon tone="wash"><Tag aria-hidden className="size-[18px]" /></RowIcon>
        <span className="flex-1 text-subhead font-semibold">Add a coupon code</span>
        <Plus aria-hidden className={`text-muted-foreground size-5 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-45" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {(open || state.status !== "idle") && (
          <m.div key="coupon" id="coupon-entry" {...reveal} className="px-4 pb-4">
            <Label htmlFor="coupon" className="sr-only">Coupon code</Label>
            <ApplyField id="coupon" value={value} placeholder="Enter code" uppercase autoFocus={focusField} applyLabel="Apply coupon" onChange={onChange} onApply={onApply} state={gated ? { status: "idle" } : errorMessage ? { status: "error", message: errorMessage } : state} />
            {gated && gatedMethod && (
              <p role="alert" className="text-destructive mt-2 text-footnote font-medium">
                {gated.code} works with {methodName(gatedMethod)} only.{" "}
                <button type="button" onClick={() => onSwitchMethod(gatedMethod, gated.code)} className="text-primary -my-3 min-h-11 font-semibold underline underline-offset-2">Pay with {methodName(gatedMethod)}</button>
              </p>
            )}
          </m.div>
        )}
      </AnimatePresence>
      {suggestions.length > 0 && (
        <div className="pb-4">
          <div className="flex items-center justify-between gap-3 px-4">
            <p id="coupon-suggestions" className="text-muted-foreground text-footnote font-semibold">Available for you</p>
            {suggestions.length > 1 && (
              <button
                type="button"
                onClick={() => onApplyAll(suggestions.map((c) => c.code))}
                disabled={state.status === "checking"}
                className="text-primary -mr-2 min-h-11 rounded-full px-2 text-footnote font-semibold transition-transform active:scale-[0.97] disabled:opacity-50 motion-reduce:active:scale-100"
              >
                Apply all applicable
              </button>
            )}
          </div>
          {/* Edge-to-edge scroller on phones: chips peek past the card padding instead of wrapping into a wall. */}
          <ul aria-labelledby="coupon-suggestions" className="mt-2 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {suggestions.map((c) => (
              <li key={c.code} className="shrink-0 snap-start">
                <button
                  type="button"
                  onClick={() => onPick(c.code)}
                  disabled={state.status === "checking"}
                  aria-label={`Apply ${c.code}, ${discountLine(c, currency)}: ${c.name}`}
                  className="flex min-h-14 max-w-[15rem] items-center gap-2.5 c-surface rounded-2xl bg-(--primary-wash) py-2 pr-3.5 pl-3 text-left transition-transform duration-150 active:scale-[0.97] disabled:opacity-50 motion-reduce:active:scale-100"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold tracking-[0.04em] uppercase">{c.code}</span>
                    <span className="text-muted-foreground block truncate text-caption">
                      {c.allowedPaymentMethods.length ? `${c.allowedPaymentMethods.map(methodName).join(" or ")} only` : c.minSubtotal != null ? `On orders ${money(Number(c.minSubtotal)).replace(/\.00$/, "")}+` : c.name}
                    </span>
                  </span>
                  <span className="text-primary shrink-0 text-footnote font-semibold">{discountLine(c, currency)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// One rounded field with its action inside: the input flexes, the button never shrinks.
function ApplyField({ id, className, value, placeholder, inputMode, uppercase, autoFocus, applyLabel, extra, onChange, onApply, state }: {
  id: string;
  className?: string;
  value: string;
  placeholder: string;
  inputMode?: "numeric";
  uppercase?: boolean;
  autoFocus?: boolean;
  applyLabel: string;
  extra?: ReactNode;
  onChange: (v: string) => void;
  onApply: () => void;
  state: ApplyState;
}) {
  const checking = state.status === "checking";
  return (
    <div className={className}>
      <div className={`flex min-h-12 items-center gap-1 rounded-2xl border bg-background py-1 pr-1 pl-3.5 transition-colors focus-within:border-primary ${state.status === "error" ? "border-destructive" : "border-border"}`}>
        <input
          id={id}
          value={value}
          inputMode={inputMode}
          placeholder={placeholder}
          autoFocus={autoFocus}
          autoCapitalize={uppercase ? "characters" : undefined}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={state.status === "error" || undefined}
          aria-describedby={state.status === "applied" || state.status === "error" ? `${id}-msg` : undefined}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (isSubmitEnter(e)) { e.preventDefault(); onApply(); } }}
          className={`nums min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground ${uppercase ? "uppercase placeholder:normal-case" : ""}`}
        />
        {extra}
        <button
          type="button"
          onClick={onApply}
          disabled={checking || !value.trim()}
          aria-label={applyLabel}
          className={buttonClass({ variant: "primary", className: "!min-h-10 h-10 shrink-0 !px-4 !text-sm disabled:opacity-35" })}
        >
          {checking ? "Checking…" : "Apply"}
        </button>
      </div>
      {state.status === "applied" && <p id={`${id}-msg`} role="status" className="mt-2 flex items-center gap-1.5 text-footnote font-medium text-emerald-700 dark:text-emerald-400"><Check aria-hidden className="size-4" />{state.message}</p>}
      {state.status === "error" && <p id={`${id}-msg`} role="alert" className="text-destructive mt-2 text-footnote font-medium">{state.message}</p>}
    </div>
  );
}
