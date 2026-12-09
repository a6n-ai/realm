import Link from "next/link";
import { CreditCardIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { formatMoney } from "@foundry/commons";
import type { payPageData } from "@/lib/customer/pay.page-data";
import { ClaimForm } from "./claim-form";

export function PayView(p: Awaited<ReturnType<typeof payPageData>>) {
  return (
    <PageShell>
      <PageHeader icon={CreditCardIcon} title="Pay for your booking" subtitle={`Reference ${p.bookingPublicId}`} />
      <SectionCard title={p.methodLabel}>
        {p.codeMessage ? <p className="mb-3 text-sm">Your code wasn&apos;t applied: {p.codeMessage}</p> : null}
        {p.pricing ? (
          <dl className="text-muted-foreground mb-3 grid gap-1 text-sm">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd className="tabular-nums">{formatMoney(p.pricing.subtotal, p.currency)}</dd>
            </div>
            {p.pricing.adjustments.map((a) => (
              <div key={a.key} className="flex justify-between">
                <dt>{a.label}</dt>
                <dd className="tabular-nums">−{formatMoney(a.amount, p.currency)}</dd>
              </div>
            ))}
            {p.pricing.taxTotal > 0 ? (
              <div className="flex justify-between">
                <dt>Tax</dt>
                <dd className="tabular-nums">{formatMoney(p.pricing.taxTotal, p.currency)}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        <p className="text-2xl font-semibold tabular-nums">
          {p.currency} {p.amount}
        </p>
        {p.instructions ? (
          <div className="text-muted-foreground mt-4 grid gap-2 text-sm">
            {p.instructions.payeeHandle ? <p>Send to {p.instructions.payeeHandle}</p> : null}
            {p.instructions.text ? <p>{p.instructions.text}</p> : null}
            <p>
              Include this reference: <span className="text-foreground font-medium">{p.instructions.reference}</span>
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground mt-4 text-sm">This payment method is not available yet.</p>
        )}
        {p.status === "awaiting_payment" || p.status === "rejected" ? (
          <div className="mt-6">
            <ClaimForm publicId={p.publicId} />
          </div>
        ) : (
          <p className="mt-6 text-sm">
            {p.status === "pending_verification" ? "We're confirming your payment." : p.status === "paid" ? "Paid. Your seat is confirmed." : p.status}
          </p>
        )}
        <Button variant="ghost" size="sm" className="mt-4" render={<Link href="/me" />}>Back to bookings</Button>
      </SectionCard>
    </PageShell>
  );
}
