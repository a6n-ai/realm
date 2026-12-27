import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import { arriveText } from "../../lib/coins/offer-text";
import { formatAed, formatDay, fromIso } from "../../lib/plan-builder";
import type { MyPlan } from "../../lib/subscribe/customer";
import { CARD } from "../home/parts";
import { vatText } from "../../lib/vat";

// The stored words, said plainly.
/** A plan or bill in words; one that waits for its money says so. */
export const planWords = (p: { status: string; payFirst: boolean }) => (p.payFirst ? "Waiting for payment" : asWords(p.status));
export const asWords = (value: string) => (value === "partial" ? "Partly paid" : value === "pending" ? "Waiting for approval" : value.charAt(0).toUpperCase() + value.slice(1));

export function MyPlans({ plans, planUrl }: { plans: MyPlan[]; planUrl: string }) {
  if (plans.length === 0) {
    return (
      <div className={cn(CARD, "flex flex-col items-start gap-4 p-6 transition-opacity duration-200 sm:p-10 motion-reduce:transition-none starting:opacity-0")}>
        <p className="type-body text-muted-foreground">You have no plan yet.</p>
        <a href={new URL("/plan", planUrl).href} className={cn(buttonVariants({ size: "lg" }), "min-h-11 rounded-full px-6")}>
          Choose a plan
        </a>
      </div>
    );
  }

  return (
    <ul className="grid gap-6 lg:grid-cols-2">
      {plans.map((plan) => (
        <li
          key={plan.id}
          className={cn(CARD, "flex flex-col gap-5 p-5 transition-opacity duration-200 sm:p-8 motion-reduce:transition-none starting:opacity-0")}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 className="type-h3 font-semibold">{plan.planName}</h2>
            <span className="inline-flex min-h-7 items-center rounded-full border border-border bg-background px-3 py-1 type-caption font-medium">
              {planWords(plan)}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-t border-border pt-4 sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="type-caption text-muted-foreground">Start date</dt>
              <dd className="mt-1 type-body-s font-medium">{plan.startDate ? formatDay(fromIso(plan.startDate)) : "None"}</dd>
            </div>
            {plan.status === "pending" ? null : (
              <>
              <div className="min-w-0">
                <dt className="type-caption text-muted-foreground">Last date</dt>
                <dd className="mt-1 type-body-s font-medium">{plan.lastDate ? formatDay(fromIso(plan.lastDate)) : "None"}</dd>
              </div>
              <div className="min-w-0">
                <dt className="type-caption text-muted-foreground">Next delivery</dt>
                <dd className="mt-1 type-body-s font-medium">{plan.nextDate ? formatDay(fromIso(plan.nextDate)) : "None"}</dd>
              </div>
              <div className="min-w-0">
                <dt className="type-caption text-muted-foreground">Days left</dt>
                <dd className="mt-1 type-body-s font-medium">
                  {plan.remaining} {plan.remaining === 1 ? "day" : "days"}
                </dd>
              </div>
              </>
            )}
            <div className="min-w-0">
              <dt className="type-caption text-muted-foreground">Total</dt>
              <dd className="mt-1 type-body-s font-medium">{formatAed(plan.totalAed)}</dd>
              {plan.vatBps ? <dd className="type-caption text-muted-foreground">{vatText(plan.totalAed, plan.vatBps)}</dd> : null}
              {plan.couponCode ? <dd className="type-caption text-muted-foreground">{`Coupon ${plan.couponCode} −${formatAed(plan.couponDiscountAed)}`}</dd> : null}
              {plan.coinDiscountAed > 0 ? <dd className="type-caption text-muted-foreground">After {formatAed(plan.coinDiscountAed)} in coins</dd> : null}
            </div>
            <div className="min-w-0">
              <dt className="type-caption text-muted-foreground">Payment</dt>
              <dd className="mt-1 type-body-s font-medium">{asWords(plan.paymentStatus)}</dd>
              {plan.earnCoins > 0 ? <dd className="type-caption text-muted-foreground">{arriveText(plan.earnCoins)}</dd> : null}
            </div>
          </dl>
          <Link to="/app/deliveries/$orderId" params={{ orderId: plan.id }} className={cn(buttonVariants({ variant: "outline" }), "min-h-11 self-start rounded-full px-6")}>
            See deliveries
          </Link>
        </li>
      ))}
    </ul>
  );
}
