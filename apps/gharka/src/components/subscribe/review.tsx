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
import { vatText } from "../../lib/vat";
import { spendLabel, type useUsableCoins } from "../coins/use-coins";
import type { useCoupon } from "../coupons/use-coupon";
import { IconTile } from "./icon-tile";
import { CardPay, payFor, WalletPay } from "./card-pay";
import { AnimatedTotal, type PricedQuote, type SummaryRow, totalText } from "./summary";

type PayBy = "card" | "cash";
type Placed = { id: string; earnCoins: number; dueAed: number };
const METHOD = { card: { id: "stripe", label: "Stripe" }, cash: { id: "cash", label: "Cash on delivery" } } as const;

const REFUSED: Record<string, string> = {
  already_waiting: "You have already placed this same order. Open your plan page to see it or pay for it.",
  start_too_soon: "It is now too late to start on that date. Pick a later start date.",
  signed_out: "Sign in again to place your order.",
  coins_changed: "Your coin balance just changed. Check the total and try again.",
};

function Amount({ label, value, saving }: { label: string; value: string; saving?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("type-label font-medium tabular-nums", saving && "text-brand")}>{value}</dd>
    </div>
  );
}

/** Step 6. Cash waits for staff to approve it; card, offered while the kitchen's Stripe is connected, starts once paid unless the kitchen approves those too. */
export function Review({ order, profile, email, cod, card, slots, mealSizeId, meals, pick, start, homeUrl, quote, coins, coupon, onPickDate, onEdit }: { order: { name: string; line: string; rows: SummaryRow[] }; profile: Profile; email: string; cod: boolean; card: string | null; slots: string[]; mealSizeId?: string; meals: string; pick: PeriodPick; start: string; homeUrl: string; quote: PricedQuote | null | undefined; coins: ReturnType<typeof useUsableCoins>; coupon: ReturnType<typeof useCoupon>; onPickDate: () => void; onEdit: () => void }) {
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
        saved.current = { id: res.id, earnCoins: res.earnCoins ?? 0, dueAed: "dueAed" in res ? res.dueAed : 0 };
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
  const needsSlot = !placed && slots.length > 0 && !slot;
  const charge = { stripeKey: card ?? "", dueAed: amountAed, pay: payCard, check: () => payFor(saved.current!.id).check(), onDone: setPaid };

  function openCard() {
    if (needsSlot) return setRefused("Choose a delivery time first.");
    setRefused(null);
    setCardOpen(true);
  }

  // One tree before and after the order is saved: a payment under way must not lose its popup, its wallet button or its error.
  return (
    <div className="flex flex-col gap-6">
      {placed ? (
        <div role="status" className="flex flex-col gap-4">
          <p className="type-title font-semibold">{byCard ? "Your order is saved, but not paid yet" : "Order placed"}</p>
          <p className="type-body text-muted-foreground">{byCard ? "Pay now to start your plan. You can also pay later from your plan page." : paid === "paid" ? "We have your payment. Your delivery days are on your plan page." : paid === "processing" ? "Your bank is still confirming the payment. Your plan page shows it once it is done." : payBy === "cash" ? "We will check it. When we approve it, we book your deliveries. Pay in cash when your food arrives." : "There is nothing to pay. We will check it, then book your deliveries."}</p>
          {placed.earnCoins > 0 ? <p className="type-body font-medium">{arriveText(placed.earnCoins)}</p> : null}
        </div>
      ) : (
        <>
          {/* The summary beside the steps is for wide screens only. */}
          <section aria-labelledby="pay-order" className="flex flex-col gap-3 lg:hidden">
            <h2 id="pay-order" className="type-title font-semibold">
              Your order
            </h2>
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
              <p className="flex flex-col">
                <span className="type-label font-semibold">{order.name}</span>
                <span className="type-caption text-muted-foreground">{order.line}</span>
              </p>
              <dl className="flex flex-col gap-2 border-t border-border pt-3 type-body-s">
                {order.rows.map(([label, value]) => (
                  <Amount key={label} label={label} value={value} />
                ))}
              </dl>
            </div>
          </section>
          <section aria-labelledby="pay-address" className="flex flex-col gap-2 max-lg:border-t max-lg:border-border max-lg:pt-6">
            <h2 id="pay-address" className="type-title font-semibold">
              Deliver to
            </h2>
            <p className="type-label font-medium">{profile.name}</p>
            <p className="type-body text-muted-foreground">{[a.building, a.street, a.area, a.emirate].filter(Boolean).join(", ")}</p>
            <p className="type-body text-muted-foreground">{profile.phone}</p>
            <Button variant="link" className="h-11 self-start px-0" onClick={onEdit}>
              Change address
            </Button>
          </section>
          {slots.length ? (
            <fieldset className="flex flex-col gap-3 border-t border-border pt-6">
              <legend className="type-title mb-3 font-semibold">Choose a delivery time</legend>
              <div className="flex flex-wrap gap-2">
                {slots.map((s) => (
                  <Button key={s} type="button" variant={slot === s ? "default" : "outline"} aria-pressed={slot === s} className="min-h-11 rounded-full px-5 tabular-nums" onClick={() => setSlot(s)}>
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
          <section aria-labelledby="pay-savings" className="flex flex-col gap-3 border-t border-border pt-6">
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
                    <label htmlFor="coupon-code" className="type-label font-medium">
                      Have a code?
                    </label>
                    <Input
                      id="coupon-code"
                      value={typed}
                      maxLength={40}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Enter code"
                      className="h-11 rounded-xl bg-card uppercase"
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
                  <Button type="submit" variant="outline" className="mt-6 min-h-11 rounded-full px-5" disabled={coupon.checking || !typed.trim()}>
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
          <section aria-label="Pay" className="flex flex-col gap-4 border-t border-border pt-6">
            {payBy ? (
              <div className="flex flex-col gap-3">
                <h2 id="pay-with" className="type-title font-semibold">
                  Pay with
                </h2>
                <PaymentMethodCards methods={methods.map((m) => METHOD[m])} value={METHOD[payBy].id} onChange={(id) => setPicked(id === "cash" ? "cash" : "card")} labelledBy="pay-with" />
              </div>
            ) : null}
            {quote ? (
              <dl className="flex flex-col gap-2 py-1 type-body-s">
                {quote.discountAed > 0 || quote.couponAed || quote.coinsAed ? <Amount label="Price" value={formatAed(Math.round((quote.totalAed + quote.discountAed + (quote.couponAed ?? 0) + (quote.coinsAed ?? 0)) * 100) / 100)} /> : null}
                {quote.discountAed > 0 ? <Amount label={quote.discountLabel ?? "Discount"} value={`-${formatAed(quote.discountAed)}`} saving /> : null}
                {quote.couponAed ? <Amount label={`Coupon ${quote.couponCode}`} value={`-${formatAed(quote.couponAed)}`} saving /> : null}
                {quote.coinsAed ? <Amount label="Coins" value={`-${formatAed(quote.coinsAed)}`} saving /> : null}
                <div className="flex items-end justify-between gap-4 border-t border-border pt-3">
                  <dt className="type-title font-semibold">Total</dt>
                  <dd className="type-h3 font-bold">
                    <AnimatedTotal quote={quote} />
                  </dd>
                </div>
                {quote.vatBps ? <dd className="text-right type-caption text-muted-foreground">{vatText(quote.totalAed, quote.vatBps)}</dd> : null}
                {quote.earnCoins > 0 ? (
                  <dd className="flex items-center justify-end gap-2 type-caption text-muted-foreground">
                    <Coins aria-hidden className="size-4 shrink-0" />
                    <span>{`This order earns ${coinsText(quote.earnCoins)} (${formatAed(quote.earnAed)}) once it is paid`}</span>
                  </dd>
                ) : null}
              </dl>
            ) : (
              <p className="type-body-s text-muted-foreground">{totalText(quote)}</p>
            )}
            {payBy ? null : <p className="type-body-s text-muted-foreground">Online ordering is closed right now. Nothing has been charged and no order has been placed.</p>}
          </section>
        </>
      )}
      <div className="flex flex-col gap-3">
        {byCard ? <WalletPay {...charge} disabled={needsSlot} /> : null}
        {byCard ? (
          <Button size="lg" className="h-12 w-full rounded-full" onClick={openCard}>
            {`Pay ${formatAed(amountAed)} by card`}
          </Button>
        ) : !placed && payBy ? (
          <Button size="lg" className="h-12 w-full rounded-full" disabled={placing || !mealSizeId} onClick={() => void place()}>
            {placing ? "Placing your order" : payBy === "cash" ? "Place order, pay cash on delivery" : "Pay by card"}
          </Button>
        ) : null}
        {refused && !placed ? (
          <p role="alert" className="type-body-s text-destructive">
            {refused}
          </p>
        ) : null}
        {placed ? (
          <a href={homeUrl} className={cn(buttonVariants({ size: "lg", variant: byCard ? "outline" : "default" }), "h-12 w-full rounded-full")}>
            Go to my plan
          </a>
        ) : null}
      </div>
      {card ? <CardPay {...charge} open={cardOpen} onOpenChange={setCardOpen} profile={profile} email={email} /> : null}
    </div>
  );
}
