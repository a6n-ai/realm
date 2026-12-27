import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Link, useRouter } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { arriveText } from "../../../lib/coins/offer-text";
import { formatAed, formatDay, fromIso } from "../../../lib/plan-builder";
import { showsPayment } from "../../../lib/subscribe/finances/due";
import { myFinancesFn } from "../../../lib/subscribe/finances/finances.fns";
import type { Profile } from "../../../lib/subscribe/customer";
import type { Bill, Finances, Transaction } from "../../../lib/subscribe/finances/service";
import { CARD } from "../../home/parts";
import { CardPay, payFor, WalletPay } from "../card-pay";
import { FOCUS } from "./day-strip";

const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" });

/** What the order costs and what has been received, while it waits for approval or money is still due. */
export function PaymentCard({ orderId, card, profile, email, earnCoins }: { orderId: string; card: string | null; profile: Profile; email: string; earnCoins: number }) {
  const router = useRouter();
  const [money, setMoney] = useState<Finances | null>(null);
  const [open, setOpen] = useState(false);
  const [paid, setPaid] = useState<"paid" | "processing" | null>(null);
  useEffect(() => {
    let live = true;
    myFinancesFn().then(
      (f) => live && setMoney(f && "bills" in f ? f : null),
      () => live && setMoney(null),
    );
    return () => {
      live = false;
    };
  }, [orderId, paid]);
  const bill = money?.bills.find((b) => b.id === orderId);
  if (!bill || !showsPayment(bill, money!.transactions)) return null;
  const due = Math.max(bill.totalAed - bill.paidAed, 0);
  const done = (outcome: "paid" | "processing") => {
    setPaid(outcome);
    void router.invalidate();
  };

  return (
    <section aria-label="Payment" className={cn(CARD, "flex flex-col gap-3 p-5")}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-h4 font-semibold">Payment</h2>
        <span className={cn("rounded-full px-3 py-1 type-caption font-semibold", due ? "bg-terracotta-tint text-terracotta" : "bg-tint text-brand")}>{due ? (bill.paidAed ? "Partly paid" : "Unpaid") : "Paid"}</span>
      </div>
      <BillAmounts bill={bill} transactions={money!.transactions} />
      {card && due > 0 && bill.status !== "cancelled" && !paid ? (
        <>
          <WalletPay stripeKey={card} dueAed={due} {...payFor(orderId)} onDone={done} />
          <Button size="lg" className="h-12 w-full rounded-full" onClick={() => setOpen(true)}>
            {`Pay ${formatAed(due)} by card`}
          </Button>
          <CardPay open={open} onOpenChange={setOpen} stripeKey={card} dueAed={due} {...payFor(orderId)} profile={profile} email={email} onDone={done} />
        </>
      ) : null}
      {paid ? (
        <p role="status" className="type-body-s font-medium">
          {paid === "paid" ? "We have your payment." : "Your bank is still confirming the payment. This page shows it once it is done."}
        </p>
      ) : null}
      {earnCoins > 0 ? <p className="type-body-s text-muted-foreground">{arriveText(earnCoins)}</p> : null}
      <Link to="/app/finances" search={{ tab: "bills" }} className={cn(FOCUS, "flex min-h-11 items-center gap-1 self-start type-body-s font-semibold text-brand")}>
        All bills
        <ChevronRight aria-hidden className="size-4" />
      </Link>
    </section>
  );
}

/** Total, discounts and every payment or refund of one order. */
export function BillAmounts({ bill, transactions }: { bill: Bill; transactions: Transaction[] }) {
  const due = Math.max(bill.totalAed - bill.paidAed, 0);
  const own = transactions.filter((t) => t.orderId === bill.id);
  return (
    <>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 type-body-s">
        {bill.discountAed > 0 ? (
          <>
            <dt className="text-muted-foreground">Discount</dt>
            <dd className="text-right font-semibold tabular-nums">{formatAed(bill.discountAed)}</dd>
          </>
        ) : null}
        {bill.couponCode ? (
          <>
            <dt className="text-muted-foreground">Coupon {bill.couponCode}</dt>
            <dd className="text-right font-semibold tabular-nums">{`−${formatAed(bill.couponDiscountAed)}`}</dd>
          </>
        ) : null}
        {bill.coinDiscountAed > 0 ? (
          <>
            <dt className="text-muted-foreground">Coin discount</dt>
            <dd className="text-right font-semibold tabular-nums">{formatAed(bill.coinDiscountAed)}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Total{bill.vat ? ` (${bill.vat})` : ""}</dt>
        <dd className="text-right font-semibold tabular-nums">{formatAed(bill.totalAed)}</dd>
        {bill.paidAed && due ? (
          <>
            <dt className="text-muted-foreground">Still to pay</dt>
            <dd className="text-right font-semibold tabular-nums">{formatAed(due)}</dd>
          </>
        ) : null}
        {own.map((t) => (
          <div key={t.id} className="contents">
            <dt className="text-muted-foreground">
              <span className="capitalize">{t.kind === "refund" ? "Refund" : t.method}</span> · {formatDay(fromIso(day.format(t.at)))}
            </dt>
            <dd className="text-right font-semibold tabular-nums">{formatAed(t.amountAed)}</dd>
          </div>
        ))}
      </dl>
      {own.length ? null : <p className="type-body-s text-muted-foreground">No payment received yet.</p>}
    </>
  );
}
