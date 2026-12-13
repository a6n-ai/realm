import { Button, buttonVariants } from "@foundry/ui/button";
import { Checkbox } from "@foundry/ui/checkbox";
import { cn } from "@foundry/ui/cn";
import { useEffect, useState } from "react";
import type { Profile } from "../../lib/subscribe/customer";
import { overlapFn, placeOrderFn } from "../../lib/subscribe/me.fns";
import { spendLabel, type useUsableCoins } from "../coins/use-coins";

const REFUSED: Record<string, string> = {
  already_waiting: "You already have an order waiting for our approval.",
  overlap: "These dates overlap your current plan. Pick a later start date.",
  start_too_soon: "That start date is now too soon. Pick a later one.",
  signed_out: "Sign in again to place your order.",
  coins_changed: "Your coin balance just changed. Check the total and try again.",
};

/** Step 6. Cash on delivery places an order that staff then approve; card stays locked until Stripe is connected and tested. */
export function Review({ profile, cod, mealSizeId, meals, days, start, freq, homeUrl, coins, onPickDate, onEdit }: { profile: Profile; cod: boolean; mealSizeId?: string; meals: string; days: number; start: string; freq?: string; homeUrl: string; coins: ReturnType<typeof useUsableCoins>; onPickDate: () => void; onEdit: () => void }) {
  const [clash, setClash] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  async function place() {
    if (!mealSizeId) return;
    setPlacing(true);
    setRefused(null);
    try {
      const res = await placeOrderFn({ data: { mealSizeId, days, start, freq, meals: meals.split(","), useCoins: coins.on } });
      if (res.ok) return setPlaced(true);
      if (res.code === "coins_changed") coins.reload();
      setRefused(REFUSED[res.code] ?? "We could not place the order. Check your plan and try again.");
    } catch {
      setRefused("We could not place the order. Try again.");
    } finally {
      setPlacing(false);
    }
  }
  useEffect(() => {
    let gone = false;
    overlapFn({ data: { days, start, freq } }).then(
      (v) => gone || setClash(v),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [days, start, freq]);
  const a = profile.address!;

  if (placed) {
    return (
      <div role="status" className="flex flex-col gap-4">
        <p className="type-title font-semibold">Order placed</p>
        <p className="type-body text-muted-foreground">We will approve it and book your deliveries. Pay in cash when your food arrives.</p>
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
      {clash ? (
        <p role="alert" className="type-body text-destructive">
          These dates overlap your current plan.{" "}
          <button type="button" onClick={onPickDate} className="font-medium underline underline-offset-4">
            Pick a later start date
          </button>
          .
        </p>
      ) : null}
      <div className="flex flex-col gap-3 border-t border-border pt-6">
        {cod && coins.usable ? (
          <label className="flex min-h-11 items-center gap-3 type-body">
            <Checkbox checked={coins.on} onCheckedChange={(on) => coins.setTicked(on === true)} />
            {spendLabel(coins.usable)}
          </label>
        ) : null}
        {cod ? (
          <Button size="lg" className="h-12 w-full rounded-full" disabled={placing || clash || !mealSizeId} onClick={() => void place()}>
            {placing ? "Placing your order" : "Order, pay cash on delivery"}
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
