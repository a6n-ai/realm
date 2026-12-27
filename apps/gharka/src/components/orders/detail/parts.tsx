import { cn } from "@foundry/ui/cn";
import type { ReactNode } from "react";
import type { OrderDetail } from "../../../lib/orders/service";
import type { orderFn } from "../../../lib/orders/orders.fns";
import type { orderPaymentsFn } from "../../../lib/payments/payments.fns";

/** What the order page's loader hands every tab. */
export type OrderData = Omit<NonNullable<Awaited<ReturnType<typeof orderFn>>>, "order"> & { order: OrderDetail; pay: Awaited<ReturnType<typeof orderPaymentsFn>> };

export function Card({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("grid content-start gap-3 rounded-xl border bg-card p-4", className)}>
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children ?? "—"}</dd>
    </div>
  );
}
