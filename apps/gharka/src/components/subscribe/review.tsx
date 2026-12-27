import { PaymentMethodCards, useWarmStripe } from "@foundry/payments/stripe/react";
import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Input } from "@foundry/ui/input";
import { Coins, TicketPercent, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PeriodPick } from "../../lib/order-periods/period";
import type { Profile } from "../../lib/subscribe/customer";
import { chargeOrder } from "../../lib/subscribe/charge-order";
import { overlapFn, placeOrderFn } from "../../lib/subscribe/me.fns";
import { arriveText, coinsText } from "../../lib/coins/offer-text";
import { type CouponRefusal, refusalText } from "../../lib/coupons/pricing";
import { formatAed } from "../../lib/plan-builder";
import { spendLabel, type useUsableCoins } from "../coins/use-coins";
import type { useCoupon } from "../coupons/use-coupon";
import { IconTile } from "./icon-tile";
import { CardPay, payFor, WalletPay } from "./card-pay";
import { addressText, OrderGlance } from "./order-glance";
import { BOTTOM_BAR } from "./plan-bar";
import { Receipt } from "./receipt";
import { PriceBreakdown, type PricedQuote, priceLines, type SummaryRow, totalText } from "./summary";

type PayBy = "card" | "cash";
/** Whether this visit has saved an order, and whether it still has to be paid. */
export type Ordered = "unpaid" | "finished" | null;
type Placed = { id: string; earnCoins: number; dueAed: number; payBy: PayBy; quote: PricedQuote | null | undefined };
const METHOD = { card: { id: "stripe", label: "Stripe" }, cash: { id: "cash", label: "Cash on delivery" } } as const;

const REFUSED: Record<string, string> = {
  already_waiting: "You have already placed this same order. Open your plan page to see it or pay for it.",
  start_too_soon: "It is now too late to start on that date. Pick a later start date.",
  signed_out: "Sign in again to place your order.",
  coins_changed: "Your coin balance just changed. Check the total and try again.",
};

/** Step 6. Cash waits for staff to approve it; card, offered while the kitchen's Stripe is connected, starts once paid unless the kitchen approves those too. */
export function Review({ order, profile, email, cod, card, slots, mealSizeId, meals, pick, start, homeUrl, quote, coins, coupon, onPickDate, onEdit, onBack, onOrdered }: { order: { name: string; line: string; rows: SummaryRow[] }; profile: Profile; email: string; cod: boolean; card: string | null; slots: string[]; mealSizeId?: string; meals: string; pick: PeriodPick; start: string; homeUrl: string; quote: PricedQuote | null | undefined; coins: ReturnType<typeof useUsableCoins>; coupon: ReturnType<typeof useCoupon>; onPickDate: () => void; onEdit: () => void; onBack: () => void; onOrdered: (ordered: Ordered) => void }) {
  const [clash, setClash] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<Placed | null>(null);
  /** The same order, readable inside a charge that began before it was placed. */
  const saved = useRef<Placed | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [paid, setPaid] = useState<"paid" | "processing" | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const methods: PayBy[] = [...(card ? (["card"] as const) : []), ...(cod ? (["cash"] as const) : [])];
  const [picked, setPicked] = useState<PayBy | null>(null);
  const payBy = picked && methods.includes(picked) ? picked : methods[0];

  useWarmStripe(payBy === "card" ? card : null);

  /** Saves the order once and gives it back, or says why it was refused. */
  async function save(): Promise<Placed | string> {
    if (saved.current) return saved.current;
    if (!mealSizeId || !payBy) return "Check your plan and try again.";
    if (slots.length && !slot) return "Choose a delivery time first.";
    try {
      const res = await placeOrderFn({ data: { mealSizeId, ...pick, start, meals: meals.split(","), useCoins: coins.on, deliverySlot: slot ?? undefined, couponCode: coupon.applied?.code, payBy } });
      if (res.ok) {
        saved.current = { id: res.id, earnCoins: res.earnCoins ?? 0, dueAed: "dueAed" in res ? res.dueAed : 0, payBy, quote };
        setPlaced(saved.current);
        return saved.current;
      }
      if (res.code === "coins_changed") coins.reload();
      // The order's own write judged the code again and refused it: say why and drop it.
      if (res.code.startsWith("coupon_")) {
        const why = refusalText(res.code as CouponRefusal, "minAed" in res ? res.minAed : undefined);
        coupon.refuse(why);
        return why;
      }
      return REFUSED[res.code] ?? "We could not place the order. Check your plan and try again.";
    } catch {
      return "We could not place the order. Try again.";
    }
  }

  async function place() {
    setPlacing(true);
    setRefused(null);
    const order = await save();
    setPlacing(false);
    if (typeof order === "string") return setRefused(order);
    setCardOpen(order.dueAed > 0);
  }

  /** Card and wallet: the order is saved when the customer pays, so closing the popup early leaves nothing behind. */
  const payCard = (tokenId: string) => chargeOrder({ save, shownAed: amountAed, charge: (id) => payFor(id).pay(tokenId) });

  useEffect(() => {
    let gone = false;
    overlapFn({ data: { ...pick, start } }).then(
      (v) => gone || setClash(v),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [pick.period, pick.set, pick.count, pick.end, start]);
  const a = profile.address!;
  const amountAed = placed ? placed.dueAed : (quote?.totalAed ?? 0);
  const byCard = Boolean(card) && !paid && amountAed > 0 && (placed ? true : payBy === "card" && Boolean(mealSizeId));
  const finished = placed !== null && !byCard;
  useEffect(() => {
    onOrdered(finished ? "finished" : placed ? "unpaid" : null);
    if (finished) window.scrollTo({ top: 0 });
    return () => onOrdered(null);
  }, [placed, finished, onOrdered]);
  // Stripe can stack two wallets, so the page leaves as much room as the bar takes.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current!;
    const page = document.documentElement.style;
    const watch = new ResizeObserver(() => page.setProperty("--pay-bar", `${el.offsetHeight}px`));
    watch.observe(el);
    return () => {
      watch.disconnect();
      page.removeProperty("--pay-bar");
    };
  }, []);
  const needsSlot = !placed && slots.length > 0 && !slot;
  const charge = { stripeKey: card ?? "", dueAed: amountAed, pay: payCard, check: () => payFor(saved.current!.id).check(), onDone: setPaid };

  function openCard() {
    if (needsSlot) return setRefused("Choose a delivery time first.");
    setRefused(null);
    setCardOpen(true);
  }

  // One tree before and after the order is saved: a payment under way must not lose its popup, its wallet button or its error.
  return (
    <div className="flex flex-col gap-6 max-sm:gap-4">
      {placed && finished ? (
        <PlacedView order={order} placed={placed} paid={paid} />
      ) : placed ? (
        <div role="status" className="flex flex-col gap-4">
          <p className="type-title font-semibold">Your order is saved, but not paid yet</p>
          <p className="type-body text-muted-foreground">Pay now to start your plan. You can also pay later from your plan page.</p>
          {placed.earnCoins > 0 ? <p className="type-body font-medium">{arriveText(placed.earnCoins)}</p> : null}
        </div>
      ) : (
        <>
          {/* The summary beside the steps is for wide screens only. */}
          <OrderGlance order={order} profile={profile} quote={quote} onEdit={onEdit} />
          <section aria-labelledby="pay-address" className="flex flex-col gap-2 max-lg:hidden">
            <h2 id="pay-address" className="type-title font-semibold">
              Deliver to
            </h2>
            <p className="type-label font-medium">{profile.name}</p>
            <p className="type-body text-muted-foreground">{addressText(a)}</p>
            <p className="type-body text-muted-foreground">{profile.phone}</p>
            <Button variant="link" className="h-11 self-start px-0" onClick={onEdit}>
              Change address
            </Button>
          </section>
          {slots.length ? (
            <fieldset className="flex flex-col gap-3 lg:border-t lg:border-border lg:pt-6">
              <legend className="type-title mb-3 font-semibold max-lg:mb-2">Choose a delivery time</legend>
              <div className="flex flex-wrap gap-2">
                {slots.map((s) => (
                  <Button key={s} type="button" variant={slot === s ? "default" : "outline"} aria-pressed={slot === s} className="min-h-11 rounded-full px-5 tabular-nums max-sm:flex-1 max-sm:px-2" onClick={() => setSlot(s)}>
                    {s.replace("-", " – ")}
                  </Button>
                ))}
              </div>
            </fieldset>
          ) : null}
          {clash ? (
            <p role="status" className="type-body text-muted-foreground">
              Your current plan also delivers on some of these dates, so you will get both. To avoid that,{" "}
              <button type="button" onClick={onPickDate} className="font-medium underline underline-offset-4">
                pick a later start date
              </button>
              .
            </p>
          ) : null}
          {payBy ? (
            <section aria-labelledby="pay-with" className="flex flex-col gap-3 max-sm:gap-2 lg:border-t lg:border-border lg:pt-6">
              <h2 id="pay-with" className="type-title font-semibold">
                Pay with
              </h2>
              <PaymentMethodCards methods={methods.map((m) => METHOD[m])} value={METHOD[payBy].id} onChange={(id) => setPicked(id === "cash" ? "cash" : "card")} labelledBy="pay-with" />
            </section>
          ) : null}
          <section aria-labelledby="pay-savings" className="flex flex-col gap-3 max-sm:gap-2 lg:border-t lg:border-border lg:pt-6">
            <h2 id="pay-savings" className="type-title font-semibold">
              Savings
            </h2>
            <div className="flex flex-col gap-2">
              {coupon.applied ? (
                <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
                  <IconTile Icon={TicketPercent} tint="green" />
                  <p className="flex min-w-0 flex-1 flex-col">
                    <span className="type-label font-semibold">{coupon.applied.code}</span>
                    <span role="status" className="type-caption text-muted-foreground">{`${formatAed(coupon.applied.discountAed)} taken off your total`}</span>
                  </p>
                  <Button type="button" variant="outline" className="min-h-11 rounded-full px-5" aria-label={`Remove code ${coupon.applied.code}`} onClick={() => { coupon.remove(); setTyped(""); }}>
                    <X aria-hidden className="size-4" />
                    Remove
                  </Button>
                </div>
              ) : (
                <form
                  className="flex items-start gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void coupon.apply(typed);
                  }}
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <label htmlFor="coupon-code" className="type-label font-medium max-lg:sr-only">
                      Have a code?
                    </label>
                    <Input
                      id="coupon-code"
                      value={typed}
                      maxLength={40}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Coupon code"
                      className="h-11 rounded-xl bg-card uppercase placeholder:normal-case"
                      aria-invalid={Boolean(coupon.error)}
                      aria-describedby={coupon.error ? "coupon-error" : undefined}
                      onChange={(e) => {
                        setTyped(e.target.value);
                        if (coupon.error) coupon.clearError();
                      }}
                    />
                    {coupon.error ? (
                      <p id="coupon-error" role="alert" className="type-caption text-destructive">
                        {coupon.error}
                      </p>
                    ) : null}
                  </div>
                  <Button type="submit" variant="outline" className="min-h-11 rounded-full px-5 lg:mt-6" disabled={coupon.checking || !typed.trim()}>
                    {coupon.checking ? "Checking" : "Apply code"}
                  </Button>
                </form>
              )}
            </div>
            {coins.balance !== null ? (
              <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
                <IconTile Icon={Coins} tint="amber" />
                <p className="flex min-w-0 flex-1 flex-col">
                  <span className="type-label font-semibold">You have {coinsText(coins.balance)}</span>
                  <span role="status" className="type-caption text-muted-foreground">
                    {coins.on ? `${formatAed(coins.offAed)} taken off your total` : coins.usable ? (payBy ? spendLabel(coins.usable) : "Coins cannot be used while online ordering is closed") : coins.balance ? "You cannot use coins on this order" : "Refer a friend to earn coins"}
                  </span>
                </p>
                {payBy && coins.usable ? (
                  <Button type="button" variant={coins.on ? "outline" : "default"} className="min-h-11 rounded-full px-5" aria-label={coins.on ? "Remove coins" : "Apply coins"} onClick={() => coins.setTicked(!coins.on)}>
                    {coins.on ? "Remove" : "Apply"}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </section>
          <section aria-label="Total" className={cn("flex flex-col gap-4 lg:border-t lg:border-border lg:pt-6", payBy && "max-lg:hidden")}>
            <div className="max-lg:hidden">{quote ? <PriceBreakdown quote={quote} /> : <p className="type-body-s text-muted-foreground">{totalText(quote)}</p>}</div>
            {payBy ? null : <p className="type-body-s text-muted-foreground">Online ordering is closed right now. Nothing has been charged and no order has been placed.</p>}
          </section>
        </>
      )}
      <div ref={bar} className={cn(BOTTOM_BAR, "flex flex-col gap-3 max-lg:gap-2 max-lg:pt-3")}>
        {refused && !placed ? (
          <p role="alert" className="type-body-s text-destructive">
            {refused}
          </p>
        ) : null}
        {byCard ? <WalletPay {...charge} disabled={needsSlot} /> : null}
        <div className="flex items-center gap-2 lg:flex-col lg:items-stretch lg:gap-3">
          {placed ? (
            <a href={homeUrl} className={cn(buttonVariants({ size: "lg", variant: byCard ? "outline" : "default" }), "h-12 min-w-0 flex-1 rounded-full bg-clip-border lg:order-last lg:flex-none")}>
              Go to my plan
            </a>
          ) : (
            <Button variant="ghost" size="lg" className="h-12 rounded-full px-4 lg:hidden" disabled={placing} onClick={onBack}>
              Back
            </Button>
          )}
          {byCard ? (
            <Button size="lg" className="h-12 min-w-0 flex-1 rounded-full bg-clip-border lg:flex-none" onClick={openCard}>
              {`Pay ${formatAed(amountAed)} by card`}
            </Button>
          ) : !placed && payBy ? (
            // A card order waits for its price: nothing is saved before the customer has seen what it costs.
            <Button size="lg" className="h-12 min-w-0 flex-1 rounded-full bg-clip-border lg:flex-none" disabled={placing || !mealSizeId || (payBy === "card" && !quote)} onClick={() => void place()}>
              {placing ? "Placing your order" : payBy === "cash" ? "Place order, pay in cash" : "Pay by card"}
            </Button>
          ) : null}
        </div>
      </div>
      {card ? <CardPay {...charge} open={cardOpen} onOpenChange={setCardOpen} profile={profile} email={email} /> : null}
    </div>
  );
}

/** The last page: what was ordered and paid, on a receipt. */
function PlacedView({ order, placed, paid }: { order: { name: string; line: string; rows: SummaryRow[] }; placed: Placed; paid: "paid" | "processing" | null }) {
  const { quote } = placed;
  const cash = placed.payBy === "cash";
  const totalAed = paid ? placed.dueAed : (quote?.totalAed ?? 0);
  const [lead, rest] = paid === "processing" ? ["Payment", "processing."] : paid === "paid" ? ["You're", "all set."] : ["Order", "placed."];
  const text =
    paid === "paid"
      ? "We have your payment. Your delivery days are on your plan page."
      : paid === "processing"
        ? "Your bank is still confirming the payment. Your plan page shows it once it is done."
        : cash && totalAed > 0
          ? "We will check it. When we approve it, we book your deliveries. Pay in cash when your food arrives."
          : "There is nothing to pay. We will check it, then book your deliveries.";
  const first = order.rows.find(([label]) => label === "First delivery");
  const details: [string, string][] = [["Order", placed.id]];
  if (totalAed > 0) details.unshift(["Pay with", cash ? "Cash on delivery" : "Stripe"]);
  if (first) details.unshift([first[0], first[1]]);
  return (
    <div role="status" className="flex flex-col items-center gap-5 py-2 text-center">
      <div className="flex flex-col items-center gap-2">
        <p className="type-h2 font-bold">
          {lead} <span className="text-brand">{rest}</span>
        </p>
        <p className="max-w-sm type-body-s text-pretty text-muted-foreground">{text}</p>
      </div>
      <Receipt
        title={order.name}
        subtitle={order.line}
        // These lines add up to the quote's total only.
        lines={quote && quote.totalAed === totalAed ? priceLines(quote) : []}
        total={{ label: paid === "paid" ? "Total paid" : paid ? "Total" : "Total to pay", value: formatAed(totalAed) }}
        details={details}
      />
      {placed.earnCoins > 0 ? <p className="type-body-s font-medium">{paid === "paid" ? `This order earns you ${coinsText(placed.earnCoins)}` : arriveText(placed.earnCoins)}</p> : null}
    </div>
  );
}
