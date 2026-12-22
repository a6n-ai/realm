"use client";

import { useTimezone } from "@foundry/design-system/timezone-provider";
import { useAppCurrency } from "@/components/app-currency";
import { sanitizeClientError } from "@foundry/commons/util/client-error";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { preconnect } from "react-dom";
// /pure: the main entry injects js.stripe.com on import, so every funnel page would load it with Stripe off.
import { loadStripe } from "@stripe/stripe-js/pure";
import type { Appearance, Stripe } from "@stripe/stripe-js";
import { Elements, ExpressCheckoutElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { useTheme } from "@foundry/themes";
import { Button as BarButton } from "@/components/kit";
import { Skeleton } from "@foundry/ui/skeleton";
import type { CardCheckoutContext } from "@/lib/payments/card-checkout-context.d1";
import { stripeAppearance } from "@/lib/payments/stripe-appearance";
import type { CardSource, PayByCardResult } from "@/lib/payments/payment-stripe.d1";
import { CardDialog } from "./card-dialog";
import { ErrorAlert, SurchargeConfirm, type PayOutcome } from "./card-parts";
import { TrustLine } from "./trust-line";
import { ReceiptPrinter, type Receipt } from "./receipt-printer";

type Pay = (source: CardSource, acceptSurcharge: boolean) => Promise<PayOutcome>;

/** Every field is null when the server could not report (3DS return, prior attempt). */
export type PaidInfo = { paidWith: string | null; totalCents: number | null; feeCents: number };
type Link = { label: string; href: string };
export type ReceiptView = { receipt: Receipt; secondary?: Link };
type Paid = ReceiptView & { outcome: "paid" | "processing"; stage: "processing" | "printing" | "complete" };

const DASHBOARD: Link = { label: "Go to my dashboard", href: "/me" };

type PanelCtx = {
  ctx: CardCheckoutContext; amountCents: number; stripePromise: Promise<Stripe | null>; appearance: Appearance;
  customerSession?: () => Promise<string | null>; busy: boolean; disabled: boolean; pay: Pay;
  paid: Paid | null; printed: () => void; dialogOpen: boolean; setDialogOpen: (open: boolean) => void;
};

const PayCtx = createContext<PanelCtx | null>(null);
const usePanel = () => {
  const c = useContext(PayCtx);
  if (!c) throw new Error("Pay pieces must sit inside CardPayProvider");
  return c;
};

type Props = {
  ctx: CardCheckoutContext;
  amountCents: number;
  onPay: (source: CardSource, acceptSurcharge: boolean) => Promise<PayByCardResult | { error: string }>;
  /** The receipt shows in place; nothing navigates. */
  onPaid: () => void;
  onProcessing: () => void;
  receipt: (info: PaidInfo) => ReceiptView;
  abandon: () => Promise<void>;
  /** Runs after a successful 3DS challenge. */
  afterAction: () => Promise<{ outcome: "paid" | "processing"; receipt?: PaidInfo }>;
  /** No pay path may run while re-quoting. */
  disabled?: boolean;
  /** Asked on each open: a secret minted at page load would expire. */
  customerSession?: () => Promise<string | null>;
  children: ReactNode;
};

const loaded = new Map<string, Promise<Stripe | null>>();
function stripeFor(key: string) {
  let p = loaded.get(key);
  if (!p) loaded.set(key, (p = loadStripe(key)));
  return p;
}

/** Starts Stripe.js early so the wallet button is ready by Pay. */
export function useWarmStripe(key: string | null | undefined) {
  if (key) {
    preconnect("https://js.stripe.com");
    preconnect("https://api.stripe.com");
  }
  useEffect(() => {
    if (key) void stripeFor(key);
  }, [key]);
}

export function CardPayProvider(props: Props) {
  const { resolvedTheme } = useTheme();
  const currency = useAppCurrency();
  const key = props.ctx.publishableKey;
  useWarmStripe(key);
  const stripePromise = useMemo(() => (key ? stripeFor(key) : null), [key]);
  if (!stripePromise) return null;
  const appearance = stripeAppearance(resolvedTheme === "dark" ? "dark" : "light");
  return (
    <Elements
      stripe={stripePromise}
      // Only the wallet button is in this Elements, so its radius doesn't round card fields.
      options={{ mode: "payment", amount: props.amountCents, currency: currency.toLowerCase(), setupFutureUsage: "off_session", appearance: { ...appearance, variables: { ...appearance.variables, borderRadius: "999px" } } }}
    >
      <Runner {...props} stripePromise={stripePromise} appearance={appearance} />
    </Elements>
  );
}

function Runner({ ctx, amountCents, stripePromise, appearance, customerSession, onPay, onPaid, onProcessing, receipt, abandon, afterAction, disabled = false, children }: Props & { stripePromise: Promise<Stripe | null>; appearance: Appearance }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState<Paid | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const inFlight = useRef(false);

  const settle = (outcome: Paid["outcome"], info: PaidInfo) => {
    setPaid({ outcome, stage: "processing", ...receipt(info) });
    (outcome === "paid" ? onPaid : onProcessing)();
  };
  const feeding = paid?.outcome === "paid" && paid.stage === "processing";
  useEffect(() => {
    if (!feeding) return;
    const t = setTimeout(() => setPaid((p) => (p ? { ...p, stage: "printing" } : p)), 700);
    return () => clearTimeout(t);
  }, [feeding]);
  const printed = () => setPaid((p) => (p ? { ...p, stage: "complete" } : p));

  useEffect(() => {
    elements?.update({ amount: amountCents });
  }, [elements, amountCents]);

  const pay: Pay = async (source, accept) => {
    if (inFlight.current || disabled) return { kind: "busy" };
    if (!stripe) return { kind: "error", message: "Payments are still loading. Please try again." };
    inFlight.current = true;
    setBusy(true);
    try {
      const r = await onPay(source, accept);
      if ("error" in r) return { kind: "error", message: r.error };
      switch (r.kind) {
        case "succeeded":
          settle("paid", { paidWith: r.receipt?.paidWith ?? null, totalCents: r.receipt?.totalCents ?? null, feeCents: r.receipt?.feeCents ?? 0 });
          return { kind: "done" };
        case "processing":
          settle("processing", { paidWith: null, totalCents: null, feeCents: 0 });
          return { kind: "done" };
        case "confirm_surcharge":
          return { kind: "confirm_surcharge", surcharge: r.surcharge, newTotal: r.newTotal };
        case "failed":
          return { kind: "error", message: r.message };
        case "requires_action": {
          const { error } = await stripe.handleNextAction({ clientSecret: r.clientSecret });
          if (error) {
            await abandon().catch((err) => console.error("card-pay: abandon failed", err));
            return { kind: "error", message: error.message ?? "Authentication failed" };
          }
          const settled = await afterAction().catch((): Awaited<ReturnType<typeof afterAction>> => ({ outcome: "processing" }));
          settle(settled.outcome, settled.receipt ?? { paidWith: null, totalCents: null, feeCents: 0 });
          return { kind: "done" };
        }
      }
    } catch (e) {
      return { kind: "error", message: sanitizeClientError(e) };
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return <PayCtx.Provider value={{ ctx, amountCents, stripePromise, appearance, customerSession, busy: busy || disabled, disabled, pay, paid, printed, dialogOpen, setDialogOpen }}>{children}</PayCtx.Provider>;
}

function Printer() {
  const { paid, printed } = usePanel();
  const currency = useAppCurrency();
  const timeZone = useTimezone();
  if (!paid) return null;
  return (
    <ReceiptPrinter
      currency={currency}
      timeZone={timeZone}
      stage={paid.stage}
      receipt={paid.receipt}
      onPrinted={printed}
      status={paid.outcome === "paid" ? "Paid" : "Processing"}
    />
  );
}

export type PaidParts = { outcome: "paid" | "processing"; ready: boolean; receipt: ReactNode; primary: Link; secondary?: Link };

/** Waits until no dialog holds the printer. */
export function PaidSwitch({ children, whenPaid }: { children: ReactNode; whenPaid: (parts: PaidParts) => ReactNode }) {
  const { paid, dialogOpen } = usePanel();
  if (!paid || dialogOpen) return children;
  return whenPaid({ outcome: paid.outcome, ready: paid.stage === "complete" || paid.outcome === "processing", receipt: <Printer />, primary: DASHBOARD, secondary: paid.secondary });
}

type Fee = { surcharge: string; newTotal: string; source: CardSource };

export function ExpressPay({ height = 48 }: { height?: number } = {}) {
  const { busy, disabled, pay } = usePanel();
  const stripe = useStripe();
  const elements = useElements();
  const { paid } = usePanel();
  const [wallets, setWallets] = useState<"loading" | "ready" | "none">("loading");
  const [error, setError] = useState<string | null>(null);
  const [fee, setFee] = useState<Fee | null>(null);
  const starting = useRef(false);

  async function settle(source: CardSource, accept: boolean) {
    const r = await pay(source, accept);
    if (r.kind === "busy") return;
    setFee(r.kind === "confirm_surcharge" ? { surcharge: r.surcharge, newTotal: r.newTotal, source } : null);
    setError(r.kind === "error" ? r.message : null);
  }

  async function onConfirm() {
    if (!stripe || !elements || busy || starting.current) return;
    starting.current = true;
    try {
      const { error: submitError } = await elements.submit();
      if (submitError) return setError(submitError.message ?? "Wallet payment failed");
      const { error: tokErr, confirmationToken } = await stripe.createConfirmationToken({ elements });
      if (tokErr || !confirmationToken) return setError(tokErr?.message ?? "Wallet payment failed");
      await settle({ confirmationTokenId: confirmationToken.id }, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wallet payment failed");
    } finally {
      starting.current = false;
    }
  }

  if (paid) return null;
  return (
    <div className={wallets === "none" ? "hidden" : "flex flex-col gap-3"}>
      {/* The slot holds the button's height while Stripe loads. */}
      <div className="relative" style={{ minHeight: height }}>
        {wallets === "loading" && <Skeleton aria-hidden className="absolute inset-0 rounded-full" />}
        <div
          inert={disabled || wallets !== "ready"}
          className={`transition-opacity duration-200 ease-soft ${wallets !== "ready" ? "opacity-0" : disabled ? "opacity-50" : ""}`}
        >
          <ExpressCheckoutElement
            options={{ buttonHeight: height }}
            onReady={(e) => setWallets(e.availablePaymentMethods ? "ready" : "none")}
            onConfirm={onConfirm}
          />
        </div>
      </div>
      {fee && <SurchargeConfirm {...fee} busy={busy} onConfirm={() => settle(fee.source, true)} onCancel={() => setFee(null)} />}
      {error && <ErrorAlert message={error} busy={busy} />}
    </div>
  );
}

export function CardPay({ dialogOpen, onDialogOpenChange, trust = true }: {
  dialogOpen: boolean;
  onDialogOpenChange: (open: boolean) => void;
  /** False when the caller places the trust line itself. */
  trust?: boolean;
}) {
  const { ctx, amountCents, pay, setDialogOpen, stripePromise, appearance, customerSession } = usePanel();
  // Without this the page would swap out from under the open dialog.
  useEffect(() => {
    setDialogOpen(dialogOpen);
    return () => setDialogOpen(false);
  }, [dialogOpen, setDialogOpen]);

  return (
    <div className="flex flex-col gap-4">
      <BarButton variant="primary" size="lg" className="w-full" onClick={() => onDialogOpenChange(true)}>Pay by card</BarButton>
      {trust && <TrustLine />}
      <CardDialog open={dialogOpen} onOpenChange={onDialogOpenChange} ctx={ctx} amountCents={amountCents} pay={pay} stripePromise={stripePromise} appearance={appearance} loadSession={customerSession} />
    </div>
  );
}
