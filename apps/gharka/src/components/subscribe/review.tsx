import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Input } from "@foundry/ui/input";
import { Coins, TicketPercent, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { PeriodPick } from "../../lib/order-periods/period";
import type { Profile } from "../../lib/subscribe/customer";
import { overlapFn, placeOrderFn } from "../../lib/subscribe/me.fns";
import { arriveText, coinsText } from "../../lib/coins/offer-text";
import { type CouponRefusal, refusalText } from "../../lib/coupons/pricing";
import { formatAed } from "../../lib/plan-builder";
import { vatText } from "../../lib/vat";
import { spendLabel, type useUsableCoins } from "../coins/use-coins";
import type { useCoupon } from "../coupons/use-coupon";
import { IconTile } from "./icon-tile";
import { AnimatedTotal, type PricedQuote, totalText } from "./summary";

const REFUSED: Record<string, string> = {
  already_waiting: "You already have an order waiting for our approval.",
  overlap: "Your current plan already has some of these dates. Pick a later start date.",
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

/** Step 6. Cash on delivery places an order that staff then approve; card stays locked until Stripe is connected and tested. */
export function Review({ profile, cod, slots, mealSizeId, meals, pick, start, homeUrl, quote, coins, coupon, onPickDate, onEdit }: { profile: Profile; cod: boolean; slots: string[]; mealSizeId?: string; meals: string; pick: PeriodPick; start: string; homeUrl: string; quote: PricedQuote | null | undefined; coins: ReturnType<typeof useUsableCoins>; coupon: ReturnType<typeof useCoupon>; onPickDate: () => void; onEdit: () => void }) {
  const [clash, setClash] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<{ earnCoins: number } | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [typed, setTyped] = useState("");

  async function place() {
    if (!mealSizeId) return;
    if (slots.length && !slot) return setRefused("Choose a delivery time first.");
    setPlacing(true);
    setRefused(null);
    try {
      const res = await placeOrderFn({ data: { mealSizeId, ...pick, start, meals: meals.split(","), useCoins: coins.on, deliverySlot: slot ?? undefined, couponCode: coupon.applied?.code } });
      if (res.ok) return setPlaced({ earnCoins: res.earnCoins ?? 0 });
      if (res.code === "coins_changed") coins.reload();
      // The order's own write judged the code again and refused it: say why and drop it.
      if (res.code.startsWith("coupon_")) return coupon.refuse(refusalText(res.code as CouponRefusal, "minAed" in res ? res.minAed : undefined));
      setRefused(REFUSED[res.code] ?? "We could not place the order. Check your plan and try again.");
    } catch {
      setRefused("We could not place the order. Try again.");
    } finally {
      setPlacing(false);
    }
  }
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

  if (placed) {
    return (
      <div role="status" className="flex flex-col gap-4">
        <p className="type-title font-semibold">Order placed</p>
        <p className="type-body text-muted-foreground">We will check it. When we approve it, we book your deliveries. Pay in cash when your food arrives.</p>
        {placed.earnCoins > 0 ? <p className="type-body font-medium">{arriveText(placed.earnCoins)}</p> : null}
        <a href={homeUrl} className={cn(buttonVariants({ size: "lg" }), "h-12 w-full rounded-full")}>
          Go to my plan
        </a>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="type-title font-semibold">Delivering to {profile.name}</p>
        <p className="type-body text-muted-foreground">{[a.building, a.street, a.area, a.emirate].filter(Boolean).join(", ")}</p>
        <p className="type-body text-muted-foreground">{profile.phone}</p>
        <Button variant="link" className="h-11 self-start px-0" onClick={onEdit}>
          Change address
        </Button>
      </div>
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
        <p role="alert" className="type-body text-destructive">
          Your current plan already has some of these dates.{" "}
          <button type="button" onClick={onPickDate} className="font-medium underline underline-offset-4">
            Pick a later start date
          </button>
          .
        </p>
      ) : null}
      <div className="flex flex-col gap-3 border-t border-border pt-6">
        <p className="type-title font-semibold">Payment</p>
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
                {coins.on ? `${formatAed(coins.offAed)} taken off your total` : coins.usable ? (cod ? spendLabel(coins.usable) : "Coins cannot be used while online ordering is closed") : coins.balance ? "You cannot use coins on this order" : "Refer a friend to earn coins"}
              </span>
            </p>
            {cod && coins.usable ? (
              <Button type="button" variant={coins.on ? "outline" : "default"} className="min-h-11 rounded-full px-5" aria-label={coins.on ? "Remove coins" : "Apply coins"} onClick={() => coins.setTicked(!coins.on)}>
                {coins.on ? "Remove" : "Apply"}
              </Button>
            ) : null}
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
        {cod ? (
          <Button size="lg" className="h-12 w-full rounded-full" disabled={placing || clash || !mealSizeId} onClick={() => void place()}>
            {placing ? "Placing your order" : "Place order, pay cash on delivery"}
          </Button>
        ) : null}
        {refused ? (
          <p role="alert" className="type-body-s text-destructive">
            {refused}
          </p>
        ) : null}
        <Button size="lg" variant="outline" className="h-12 w-full rounded-full" disabled aria-describedby="pay-locked">
          Pay by card
        </Button>
        <p id="pay-locked" className="type-body-s text-muted-foreground">
          Online payment is not open yet. Nothing has been charged and no order has been placed.
        </p>
        <a href={homeUrl} className="inline-flex min-h-11 items-center self-start type-label font-medium underline underline-offset-4">
          Go to my plan
        </a>
      </div>
    </div>
  );
}
