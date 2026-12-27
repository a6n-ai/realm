import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle } from "@foundry/ui/sheet";
import { Link } from "@tanstack/react-router";
import { ArrowDownLeft, ChevronRight, CreditCard, FileText } from "lucide-react";
import type { ReactNode } from "react";
import { formatAed, formatDay, fromIso } from "../../../lib/plan-builder";
import { monthOf } from "../../../lib/subscribe/finances/month";
import type { Bill, Transaction } from "../../../lib/subscribe/finances/service";
import { CARD } from "../../home/parts";
import { IconTile } from "../icon-tile";
import { asWords, planWords } from "../my-plans";
import { BillAmounts } from "../plan/payment-card";
import { FOCUS } from "../plan/day-strip";
import { useSheet, useSheetSide } from "../use-sheet";

const METHODS: Record<string, string> = { stripe: "Card", cash: "Cash", bank_transfer: "Bank transfer", card_terminal: "Card machine", wallet: "Wallet" };
const moment = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });
const CHIP = "inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 type-caption font-medium";

/** Rows arrive newest first, so each month is one run. */
function Months<T>({ rows, at, aside, children }: { rows: T[]; at: (row: T) => number; aside?: (rows: T[]) => string; children: (row: T) => ReactNode }) {
  // Not Map.groupBy: phones older than iOS 17.4 lack it.
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const label = monthOf(at(row));
    groups.set(label, [...(groups.get(label) ?? []), row]);
  }
  return [...groups].map(([label, group]) => (
    <section key={label} className="flex flex-col gap-2">
      <div className="flex justify-between gap-4 px-4 type-caption text-muted-foreground">
        <h2 className="font-semibold uppercase tracking-wider">{label}</h2>
        {aside ? <p className="tabular-nums">{aside(group)}</p> : null}
      </div>
      <ul className={cn(CARD, "divide-y divide-border overflow-hidden")}>{group.map(children)}</ul>
    </section>
  ));
}

function Empty({ text, publicUrl }: { text: string; publicUrl: string }) {
  return (
    <div className={cn(CARD, "flex flex-col items-start gap-4 p-5 sm:p-8")}>
      <p className="type-body text-muted-foreground">{text}</p>
      <a href={new URL("/plan", publicUrl).href} className={cn(buttonVariants({ variant: "outline" }), "min-h-11 rounded-full px-6")}>
        Build a plan
      </a>
    </div>
  );
}

export function Bills({ bills, transactions, publicUrl }: { bills: Bill[]; transactions: Transaction[]; publicUrl: string }) {
  const side = useSheetSide();
  const detail = useSheet<Bill>();
  const open = detail.value;
  if (!bills.length) return <Empty text="No bills yet." publicUrl={publicUrl} />;
  return (
    <>
      <Months rows={bills} at={(b) => b.createdAt} aside={([first]) => `Paid ${formatAed(first!.monthPaidAed)}`}>
        {(b) => (
          <li key={b.id}>
            <button type="button" onClick={() => detail.show(b)} className={cn(FOCUS, "flex w-full items-center gap-3 p-4 text-left")}>
              <IconTile Icon={FileText} tint="green" />
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <span className="flex w-full justify-between gap-3 type-body font-semibold">
                  <span className="truncate">{b.planName}</span>
                  <span className="shrink-0 tabular-nums">{formatAed(b.totalAed)}</span>
                </span>
                <span className="type-body-s">
                  {formatDay(fromIso(b.startDate))}
                  {b.lastDate && b.lastDate !== b.startDate ? ` to ${formatDay(fromIso(b.lastDate))}` : null}
                </span>
                <span className="type-caption text-muted-foreground">Ordered {moment.format(b.createdAt)}</span>
                {b.vat ? <span className="type-caption text-muted-foreground">{b.vat}</span> : null}
                {b.discountAed > 0 ? <span className="type-caption text-muted-foreground">Discount {formatAed(b.discountAed)}</span> : null}
                {b.coinDiscountAed > 0 ? <span className="type-caption text-muted-foreground">Coin discount {formatAed(b.coinDiscountAed)}</span> : null}
                <span className="flex flex-wrap gap-2 pt-1">
                  <span className={CHIP}>{planWords(b)}</span>
                  <span className={cn(CHIP, b.paymentStatus === "paid" && "bg-tint text-brand")}>{asWords(b.paymentStatus)}</span>
                </span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        )}
      </Months>
      {detail.turn && open ? (
        <Sheet key={detail.turn} side={side} open={detail.open} onOpenChange={(next) => !next && detail.hide()}>
          <SheetContent>
            <SheetTitle className="px-5 pt-5 type-h4 font-semibold">{open.planName}</SheetTitle>
            <div className="mx-auto flex w-full max-w-lg flex-col gap-4 p-5">
              <div className="flex flex-col gap-1">
                <p className="type-body-s">
                  {formatDay(fromIso(open.startDate))}
                  {open.lastDate && open.lastDate !== open.startDate ? ` to ${formatDay(fromIso(open.lastDate))}` : null}
                </p>
                <p className="type-caption text-muted-foreground">Ordered {moment.format(open.createdAt)}</p>
                <p className="flex flex-wrap gap-2 pt-1">
                  <span className={CHIP}>{planWords(open)}</span>
                  <span className={cn(CHIP, open.paymentStatus === "paid" && "bg-tint text-brand")}>{asWords(open.paymentStatus)}</span>
                </p>
              </div>
              <BillAmounts bill={open} transactions={transactions} />
              <Link to="/app/deliveries/$orderId" params={{ orderId: open.id }} className={cn(FOCUS, "flex min-h-11 items-center gap-1 self-start type-body-s font-semibold text-brand")}>
                Open plan
                <ChevronRight aria-hidden className="size-4" />
              </Link>
            </div>
          </SheetContent>
        </Sheet>
      ) : null}
    </>
  );
}

export function Transactions({ transactions, publicUrl }: { transactions: Transaction[]; publicUrl: string }) {
  if (!transactions.length) return <Empty text="No payments yet." publicUrl={publicUrl} />;
  return (
    <Months rows={transactions} at={(t) => t.at}>
      {(t) => (
        <li key={t.id} className="flex items-center gap-3 p-4">
          <IconTile Icon={t.kind === "refund" ? ArrowDownLeft : CreditCard} tint={t.kind === "refund" ? "blue" : "green"} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-body-s font-semibold">
              {t.kind === "refund" ? "Refund" : "Payment"} · {METHODS[t.method] ?? "Other"}
            </span>
            <span className="type-caption text-muted-foreground">
              {moment.format(t.at)} · {t.planName}
            </span>
          </span>
          <span className="type-label font-medium tabular-nums">
            {t.kind === "refund" ? "+" : "-"}
            {formatAed(t.amountAed)}
          </span>
        </li>
      )}
    </Months>
  );
}
