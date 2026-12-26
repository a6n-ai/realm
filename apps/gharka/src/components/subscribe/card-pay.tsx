import { CardPayDialog } from "@foundry/payments/stripe/react";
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
    variables: { fontFamily: "Outfit, system-ui, sans-serif", colorPrimary: v("--brand"), colorBackground: v("--card"), colorText: v("--foreground"), colorTextSecondary: v("--muted-foreground"), colorDanger: v("--destructive"), borderRadius: "12px" },
    rules: {
      ".Input": { border: `1px solid ${v("--control-border")}`, boxShadow: "none", padding: "14px" },
      ".Input:focus": { border: `1px solid ${v("--ring")}`, boxShadow: `0 0 0 1px ${v("--ring")}`, outline: "none" },
      ".Tab": { border: `1px solid ${v("--border")}`, boxShadow: "none" },
      ".Tab--selected": { border: `1px solid ${v("--ring")}`, boxShadow: `0 0 0 1px ${v("--ring")}` },
    },
  };
}

/** The shared card popup, paying for one of the customer's own orders. */
export function CardPay({ open, onOpenChange, stripeKey, orderId, dueAed, profile, email, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; stripeKey: string; orderId: string; dueAed: number; profile: Profile; email: string; onDone: (outcome: "paid" | "processing") => void }) {
  const look = useMemo(() => (open ? appearance() : undefined), [open]);
  const a = profile.address;
  return (
    <CardPayDialog
      open={open}
      onOpenChange={onOpenChange}
      publishableKey={stripeKey}
      amountCents={Math.round(dueAed * 100)}
      currency="aed"
      appearance={look}
      payLabel={`Pay ${formatAed(dueAed)}`}
      prefill={{ name: profile.name, email, phone: profile.phone, address: { line1: a?.building ?? "", line2: [a?.street, a?.area].filter(Boolean).join(", "), city: a?.emirate ?? "", state: a?.emirate ?? "", postal_code: "", country: "AE" } }}
      pay={(tokenId) => payOrderFn({ data: { orderId, tokenId } })}
      afterAction={() => paidOrderFn({ data: { orderId } })}
      onDone={(outcome) => {
        onOpenChange(false);
        onDone(outcome);
      }}
    />
  );
}
