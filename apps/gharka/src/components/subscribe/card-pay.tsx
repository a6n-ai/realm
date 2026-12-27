import { CardPayDialog, type CardPayResult, ExpressPay } from "@foundry/payments/stripe/react";
import { type ComponentProps, useMemo } from "react";
import { formatAed } from "../../lib/plan-builder";
import type { Profile } from "../../lib/subscribe/customer";
import { paidOrderFn, payOrderFn } from "../../lib/subscribe/me.fns";

/** Stripe draws its fields in its own frame, which cannot read our CSS variables, so the theme in use is copied in. */
function appearance(): ComponentProps<typeof CardPayDialog>["appearance"] {
  const css = getComputedStyle(document.body);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    theme: css.colorScheme === "dark" ? "night" : "stripe",
    variables: { fontFamily: "Outfit, system-ui, sans-serif", colorPrimary: v("--brand"), colorBackground: v("--card"), colorText: v("--foreground"), colorTextSecondary: v("--muted-foreground"), colorDanger: v("--destructive"), borderRadius: "16px", spacingUnit: "4px" },
    rules: {
      ".Input": { border: `1px solid ${v("--control-border")}`, boxShadow: "none", padding: "14px" },
      ".Input:focus": { border: `1px solid ${v("--ring")}`, boxShadow: `0 0 0 3px ${v("--tint")}`, outline: "none" },
      ".Tab": { border: `1px solid ${v("--border")}`, boxShadow: "none" },
      ".Tab--selected": { border: `1px solid ${v("--ring")}`, boxShadow: `0 0 0 3px ${v("--tint")}` },
      ".Label": { fontSize: "13px", fontWeight: "600", color: v("--muted-foreground") },
    },
  };
}

type PayProps = {
  stripeKey: string;
  dueAed: number;
  pay: (tokenId: string) => Promise<CardPayResult>;
  check: () => Promise<"paid" | "processing">;
  onDone: (outcome: "paid" | "processing") => void;
};

/** How a saved order is charged and looked up again. */
export const payFor = (orderId: string): Pick<PayProps, "pay" | "check"> => ({
  pay: (tokenId) => payOrderFn({ data: { orderId, tokenId } }),
  check: () => paidOrderFn({ data: { orderId } }),
});

const stripeProps = ({ stripeKey, dueAed, pay, check }: PayProps) => ({ publishableKey: stripeKey, amountCents: Math.round(dueAed * 100), currency: "aed", pay, afterAction: check });

/** Apple Pay, Google Pay or Link, on the page above the card button. */
export function WalletPay({ disabled, ...p }: PayProps & { disabled?: boolean }) {
  return <ExpressPay {...stripeProps(p)} disabled={disabled} onDone={p.onDone} />;
}

/** The shared card popup in this website's colours and font. */
export function CardPay({ open, onOpenChange, profile, email, ...p }: PayProps & { open: boolean; onOpenChange: (open: boolean) => void; profile: Profile; email: string }) {
  const look = useMemo(() => (open ? appearance() : undefined), [open]);
  const a = profile.address;
  return (
    <CardPayDialog
      {...stripeProps(p)}
      open={open}
      onOpenChange={onOpenChange}
      appearance={look}
      payLabel={`Pay ${formatAed(p.dueAed)}`}
      prefill={{ name: profile.name, email, phone: profile.phone, address: { line1: a?.building ?? "", line2: [a?.street, a?.area].filter(Boolean).join(", "), city: a?.emirate ?? "", state: a?.emirate ?? "", postal_code: "", country: "AE" } }}
      onDone={(outcome) => {
        onOpenChange(false);
        p.onDone(outcome);
      }}
    />
  );
}
