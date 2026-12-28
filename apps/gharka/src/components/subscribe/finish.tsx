import type { ComponentProps } from "react";
import { useCallback, useEffect, useState } from "react";
import type { ChoiceSearch } from "../../lib/subscribe/choices";
import { type Me, meFn } from "../../lib/subscribe/me.fns";
import type { useUsableCoins } from "../coins/use-coins";
import type { useCoupon } from "../coupons/use-coupon";
import { DeliveryForm } from "./delivery-form";
import { type Ordered, Review } from "./review";
import { SignIn } from "./sign-in";

export const FINISH_TITLES = { 4: "Sign in or create an account", 5: "Where should we deliver?", 6: "Payment" } as const;

/** Steps 4 to 6 on the public page: which one the customer is on follows from who they are, not from the URL. */
export function useAccount(enabled: boolean) {
  const [me, setMe] = useState<Me>();
  const [editing, setEditing] = useState(false);
  const reload = useCallback(() => meFn().then(setMe, () => setMe({ state: "signed_out" })), []);
  useEffect(() => {
    if (enabled && !me) void reload();
  }, [enabled, me, reload]);
  const needsDetails = me?.state === "ok" && (!me.profile.phone || !me.profile.address);
  const shown: 4 | 5 | 6 = me?.state === "ok" ? (needsDetails || editing ? 5 : 6) : 4;
  return { me, shown, reload, setEditing, needsDetails };
}

export function Finish({ account, siteKey, homeUrl, mealSizeId, c, order, quote, coins, coupon, onPickDate, onBack, onOrdered }: { account: ReturnType<typeof useAccount>; siteKey: string; homeUrl: string; mealSizeId?: string; c: ChoiceSearch; order: ComponentProps<typeof Review>["order"]; quote: ComponentProps<typeof Review>["quote"]; coins: ReturnType<typeof useUsableCoins>; coupon: ReturnType<typeof useCoupon>; onPickDate: () => void; onBack: () => void; onOrdered: (ordered: Ordered) => void }) {
  const { me, shown, reload, setEditing } = account;
  const staff = me?.state === "staff";
  // The app home sends staff on to their dashboard.
  useEffect(() => {
    if (staff) window.location.replace(homeUrl);
  }, [staff, homeUrl]);
  if (!me || me.state === "staff") {
    return (
      <p role="status" className="type-body text-muted-foreground">
        One moment.
      </p>
    );
  }
  if (me.state === "conflict") {
    return (
      <p role="alert" className="type-body">
        We could not set up this account. Please contact us.
      </p>
    );
  }
  if (me.state === "signed_out") {
    const draft = mealSizeId && c.plan && c.portion && c.meals && c.period && c.set && c.count ? { plan: c.plan, portion: c.portion, meals: c.meals, period: c.period, set: c.set, count: c.count, ...(c.end && { start: c.start, end: c.end }) } : undefined;
    return <SignIn siteKey={siteKey} draft={draft} onDone={reload} />;
  }
  if (shown === 5) {
    return (
      <DeliveryForm
        profile={me.profile}
        onSaved={async () => {
          await reload();
          setEditing(false);
        }}
      />
    );
  }
  return <Review order={order} profile={me.profile} email={me.email} cod={me.cod} card={me.card} slots={me.slots} mealSizeId={mealSizeId} meals={c.meals!} pick={{ period: c.period!, set: c.set!, count: c.count!, end: c.end }} start={c.start!} homeUrl={homeUrl} quote={quote} coins={coins} coupon={coupon} onPickDate={onPickDate} onEdit={() => setEditing(true)} onBack={onBack} onOrdered={onOrdered} />;
}
