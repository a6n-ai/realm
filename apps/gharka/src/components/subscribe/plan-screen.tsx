import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Link, useRouter } from "@tanstack/react-router";
import { Popover, PopoverContent, PopoverTrigger } from "@foundry/ui/popover";
import { CalendarArrowUp, ChevronDown, Info, Pause, Play, UtensilsCrossed } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatDay, fromIso } from "../../lib/plan-builder";
import type { MyDeliveries, MyDelivery, MyPlan, Profile } from "../../lib/subscribe/customer";
import { changeMyDayFn, myDayMealsFn } from "../../lib/subscribe/me.fns";
import { endsSoon, planAfter } from "../../lib/subscribe/plan-state";
import { DishThumb } from "../catalog/pictures";
import { CARD, DietMark } from "../home/parts";
import { mondayOf } from "./plan/dates";
import { DayStrip, FOCUS } from "./plan/day-strip";
import { type DayMeals, MealSheet } from "./plan/meal-sheet";
import { MoveSheet } from "./plan/move-sheet";
import { useSheet } from "./use-sheet";
import { PaymentCard } from "./plan/payment-card";
import { PauseSheet } from "./plan/pause-sheet";

const WHY: Record<string, string> = {
  too_late: "That day is past its cut-off, so it can no longer change.",
  not_found: "That day can not be changed.",
  bad_day: "That date is not open any more. Pick another one.",
  signed_out: "Sign in again to change a delivery.",
  pause_limit: "That would go past the pause limit for your plan. Contact us if you need more.",
};
const STATUS: Record<string, { label: string; dot: string }> = {
  active: { label: "Active", dot: "bg-brand" },
  pending: { label: "Waiting for approval", dot: "bg-terracotta" },
  cancelled: { label: "Cancelled", dot: "bg-destructive" },
  completed: { label: "Plan over", dot: "bg-muted-foreground" },
};
const statusOf = (s: string) => STATUS[s] ?? { label: s, dot: "bg-muted-foreground" };

type Kind = "scheduled" | "delivered" | "paused" | "closed";
const kindOf = (d: MyDelivery, today: string): Kind => (d.status === "paused" ? (d.closed ? "closed" : "paused") : d.date < today ? "delivered" : "scheduled");
const KIND: Record<Kind, { label: string; chip: string; dot: string }> = {
  scheduled: { label: "Scheduled", chip: "bg-tint text-brand", dot: "bg-brand" },
  delivered: { label: "Delivered", chip: "bg-sky-tint text-sky-ink", dot: "bg-sky-ink" },
  paused: { label: "Paused", chip: "bg-terracotta-tint text-terracotta", dot: "bg-terracotta" },
  closed: { label: "Kitchen closed", chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
};

/** The customer's home: which plan, how much of it is left, and the week's deliveries. */
export function PlanScreen({ card, profile, email, plans, plan, detail, publicUrl }: { card: string | null; profile: Profile; email: string; plans: MyPlan[]; plan: MyPlan; detail: MyDeliveries; publicUrl: string }) {
  const { name } = profile;
  const first = name.includes("@") ? "" : name.trim().split(/\s+/)[0];
  const state = plan.payFirst ? { ...STATUS.pending!, label: "Waiting for payment" } : statusOf(plan.over ? "completed" : plan.status);
  const running = plan.status === "active" && !plan.over;
  /** Nothing on it can change any more. */
  const closed = plan.over || plan.status === "cancelled";
  const after = planAfter(plans, plan);
  const pausing = useSheet();
  const total = detail.deliveries.filter((d) => d.status !== "paused").length;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="type-h2 font-bold">{first ? <>Hi, <span className="text-brand">{first}.</span></> : <>Your <span className="text-brand">deliveries.</span></>}</h1>

      {plans.length > 1 ? (
        <nav aria-label="Your plans" className="flex gap-2 overflow-x-auto pb-1">
          {plans.map((p) => (
            <Link key={p.id} to="/app/deliveries/$orderId" params={{ orderId: p.id }} aria-current={p.id === plan.id ? "page" : undefined} className={cn(FOCUS, "flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 type-body-s font-semibold transition-colors aria-[current=page]:border-brand aria-[current=page]:bg-tint aria-[current=page]:text-brand")}>
              {p.planName}
              {p.over ? <span className="type-caption font-semibold text-muted-foreground">Over</span> : p.status === "active" ? null : <span className="type-caption font-semibold text-terracotta">{p.payFirst ? "To pay" : p.status === "pending" ? "Pending" : statusOf(p.status).label}</span>}
              {p.startDate ? <span className="type-caption font-normal text-muted-foreground">{formatDay(fromIso(p.startDate))}</span> : null}
            </Link>
          ))}
        </nav>
      ) : null}

      <section className={cn(CARD, "flex flex-col gap-2.5 p-5")}>
        <h2 className="type-h3 font-semibold">{plan.planName}</h2>
        <p className="flex flex-wrap items-center gap-x-2 type-body-s">
          <span className={cn("rounded-full px-2.5 py-0.5 type-caption font-semibold", running ? "bg-tint text-brand" : "bg-muted text-muted-foreground")}>{state.label}</span>
          {running ? <span className="text-muted-foreground tabular-nums">{plan.remaining} of {total} days left</span> : null}
        </p>
        {running && total ? (
          <div className="h-1.5 overflow-hidden rounded-full bg-tint" role="progressbar" aria-label="Days used" aria-valuemin={0} aria-valuemax={total} aria-valuenow={total - plan.remaining}>
            <div className="h-full rounded-full bg-brand" style={{ width: `${((total - plan.remaining) / total) * 100}%` }} />
          </div>
        ) : null}
        <p className="type-body-s text-muted-foreground">
          {[plan.portion, `${plan.meals.length} ${plan.meals.length === 1 ? "meal" : "meals"} a day`, plan.lastDate ? `${plan.over ? "ended" : "ends"} ${formatDay(fromIso(plan.lastDate))}` : null].filter(Boolean).join(" · ")}
        </p>
        {plan.payFirst ? <p className="type-body-s font-medium">Your plan starts once you pay. If your start day has passed by then, it starts on the next open day.</p> : null}
        {closed || endsSoon(plan, detail.today) ? <Renew plan={plan} after={after} closed={closed} publicUrl={publicUrl} /> : null}
        <details className="group">
          <summary className={cn(FOCUS, "flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 type-body-s font-semibold text-brand [&::-webkit-details-marker]:hidden")}>
            Plan details
            <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 pb-2 type-body-s">
            {[
              ["Meals", plan.meals.join(", ")],
              ["Deliver to", plan.address],
            ].map(([term, value]) =>
              value ? (
                <div key={term} className="contents">
                  <dt className="text-muted-foreground">{term}</dt>
                  <dd className="font-semibold">{value}</dd>
                </div>
              ) : null,
            )}
          </dl>
        </details>
        {detail.deliveries.some((d) => d.canPause || d.canResume) ? (
          <Button type="button" variant="secondary" className="h-12 w-full rounded-full" onClick={() => pausing.show(true)}>
            Pause or resume days
          </Button>
        ) : null}
        {pausing.turn ? <PauseSheet key={pausing.turn} detail={detail} open={pausing.open} onClose={pausing.hide} /> : null}
        <Link to="/app/support" search={{ order: plan.id }} className={cn(FOCUS, "w-fit type-caption font-semibold text-brand underline underline-offset-4")}>
          Need help with this plan?
        </Link>
      </section>

      <PaymentCard key={`payment-${plan.id}`} orderId={plan.id} card={card} profile={profile} email={email} earnCoins={plan.earnCoins} />

      {detail.deliveries.length ? (
        <Week key={`week-${plan.id}`} detail={detail} closed={closed} />
      ) : plan.payFirst ? null : (
        <p className={cn(CARD, "px-5 py-6 type-body text-muted-foreground")}>
          {plan.status === "pending" ? "We have your order. Your delivery days appear here once we approve it." : "There are no delivery days on this plan."}
        </p>
      )}
    </div>
  );
}

/** What to do next with a plan that is over, was cancelled or is in its last week. */
function Renew({ plan, after, closed, publicUrl }: { plan: MyPlan; after: MyPlan | undefined; closed: boolean; publicUrl: string }) {
  if (after)
    return (
      <p className="flex flex-wrap items-center gap-x-2 border-t border-border pt-3 type-body-s">
        <span className="text-muted-foreground">Your next plan starts {formatDay(fromIso(after.startDate))}.</span>
        <Link to="/app/deliveries/$orderId" params={{ orderId: after.id }} className={cn(FOCUS, "inline-flex min-h-11 items-center font-semibold text-brand underline underline-offset-4")}>
          See {after.planName}
        </Link>
      </p>
    );
  const again = closed ? "flex-1 sm:flex-none" : "w-full";
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <div>
        <h3 className="type-title font-semibold">{plan.over ? "Your plan is over" : closed ? "This plan was cancelled" : "Your plan ends soon"}</h3>
        <p className="type-body-s text-muted-foreground">{closed ? "Order the same meals again, or choose something new." : "Renew now to keep your meals coming."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={new URL(`/plan?${plan.renew}`, publicUrl).href} className={cn(buttonVariants({ size: "lg" }), again, "h-12 rounded-full px-6")}>
          {plan.status === "cancelled" ? "Order again" : "Renew plan"}
        </a>
        {closed ? (
          <a href={new URL("/plan", publicUrl).href} className={cn(buttonVariants({ size: "lg", variant: "outline" }), again, "h-12 rounded-full px-6")}>
            Choose another
          </a>
        ) : null}
      </div>
    </div>
  );
}

const ACTION = "h-12 rounded-full";
const until = (at: number, timeZone: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone }).format(at);

/** One week at a time: swipe or arrows to move, tap a day to see its food and actions. */
function Week({ detail, closed }: { detail: MyDeliveries; closed: boolean }) {
  const { today } = detail;
  const byDate = new Map(detail.deliveries.map((d) => [d.date, d]));
  const next = detail.deliveries.find((d) => d.date >= today && d.status === "scheduled")?.date;
  const [selected, setSelected] = useState(byDate.has(today) ? today : (next ?? detail.deliveries.at(-1)!.date));
  const week = mondayOf(selected);
  const lastDate = detail.deliveries.at(-1)!.date;

  return (
    <>
      <section aria-label="Delivery week" className={cn(CARD, "px-3 pt-3 pb-4 sm:px-5")}>
        <DayStrip
          week={week}
          onWeek={(monday) => setSelected(detail.deliveries.find((d) => mondayOf(d.date) === monday)?.date ?? monday)}
          first={mondayOf(detail.deliveries[0]!.date)}
          last={mondayOf(detail.moveTo.at(-1) ?? lastDate)}
          today={today}
          selected={selected}
          onPick={setSelected}
          day={(date) => {
            const d = byDate.get(date);
            if (!d) return { label: "no delivery" };
            const kind = kindOf(d, today);
            return { label: KIND[kind].label, dot: KIND[kind].dot, truck: kind === "scheduled" || kind === "delivered" };
          }}
          extra={
            <Popover>
              <PopoverTrigger aria-label="What the colours mean" className={cn(FOCUS, "grid size-11 place-items-center rounded-full text-muted-foreground")}>
                <Info aria-hidden className="size-4" />
              </PopoverTrigger>
              <PopoverContent align="end" className="w-52">
                <ul className="flex flex-col gap-2 type-body-s">
                  {(Object.keys(KIND) as Kind[]).map((k) => (
                    <li key={k} className="flex items-center gap-2">
                      <span aria-hidden className={cn("size-2.5 rounded-full", KIND[k].dot)} />
                      {KIND[k].label}
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
          }
        />
      </section>

      <DayPanel
        detail={detail}
        closed={closed}
        date={selected}
        day={byDate.get(selected)}
        today={today}
        isNext={selected === next}
        moveTo={(byDate.get(selected)?.moveTo ?? detail.moveTo).filter((d) => d > selected)}
        lastDate={lastDate}
        timeZone={detail.timeZone}
        onGo={setSelected}
      />
    </>
  );
}

/** The customer's own dishes by date: undefined while loading, null until the kitchen releases that week. */
function useDayMeals(orderId: string, date: string) {
  const [byDate, setByDate] = useState<Record<string, DayMeals | null>>({});
  const load = useCallback(() => myDayMealsFn({ data: { orderId, date } }).then((meals) => setByDate((all) => ({ ...all, [date]: meals })), () => {}), [orderId, date]);
  useEffect(() => void load(), [load]);
  return { meals: byDate[date], reload: load };
}

function DayFood({ meals }: { meals: DayMeals }) {
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <p className="type-overline font-semibold text-muted-foreground">Your meals</p>
      <ul className="divide-y divide-border">
        {meals.map((d) => (
          <li key={d.key} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
            <DishThumb name={d.name} image={d.image} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="type-caption text-muted-foreground">
                {d.category}
                {d.chosen ? <span className="ml-2 rounded-full bg-tint px-2 py-0.5 font-semibold text-brand">Your pick</span> : null}
              </span>
              <span className="type-body font-semibold">{d.name}</span>
            </span>
            <DietMark veg={d.veg} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function DayPanel({ detail, closed, date, day, today, isNext, moveTo, lastDate, timeZone, onGo }: { detail: MyDeliveries; closed: boolean; date: string; day: MyDelivery | undefined; today: string; isNext: boolean; moveTo: string[]; lastDate: string; timeZone: string; onGo: (date: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"pause" | "resume" | "move" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const moving = useSheet();
  const canChange = Boolean(day && (day.canPause || day.canResume));
  const editing = useSheet();
  const { meals, reload } = useDayMeals(detail.id, date);
  useEffect(() => setError(null), [date]);
  const canMove = canChange && moveTo.length > 0;
  const dayName = formatDay(fromIso(date));
  // Why the dishes cannot be changed; the Edit meal button stays and says so.
  const blocked = !day
    ? { title: "No delivery", text: `Nothing is delivered on ${dayName}, so there is nothing to pick.` }
    : day.status === "paused"
      ? { title: "This day is paused", text: day.canResume ? "Resume it or move it first, then pick your dishes." : canMove ? "Move it first, then pick your dishes." : "It can no longer be changed." }
      : !day.canPause
        ? { title: "Changes are closed", text: detail.status === "active" ? `The cut-off for ${dayName} has passed.` : "This plan is not active." }
        : null;

  async function change(action: "pause" | "resume" | "move", to?: string) {
    setError(null);
    setBusy(action);
    try {
      const res = await changeMyDayFn({ data: { orderId: detail.id, date, action, to } });
      if (!res.ok) setError(WHY[res.code] ?? "Could not save. Try again.");
      else moving.hide();
      await router.invalidate();
    } catch {
      setError("Could not save. Try again.");
    } finally {
      setBusy(null);
    }
  }

  const kind = day ? kindOf(day, today) : null;
  const coming = kind === "scheduled" || kind === "delivered";
  // One line, and nothing the status chip already says.
  const note = !day
    ? "No delivery on this day."
    : day.canPause
      ? `${day.makeup ? "Added for a day you moved or paused. " : ""}Change it until ${until(day.cutoffAt, timeZone)}.`
      : day.canResume
        ? `Resume it until ${until(day.cutoffAt, timeZone)}.`
        : kind === "scheduled"
          ? "The cut-off has passed, so the kitchen is on it."
          : null;

  return (
    <section aria-live="polite" className={cn(CARD, "flex flex-col gap-4 p-5")}>
      <div className="flex items-center justify-between gap-3">
        <div>
          {isNext ? <p className="type-overline font-semibold text-brand">Next delivery</p> : null}
          <h3 className="type-h4 font-semibold">{date === today ? "Today, " : ""}{formatDay(fromIso(date))}</h3>
        </div>
        {kind ? <span className={cn("rounded-full px-3 py-1 type-caption font-semibold", KIND[kind].chip)}>{KIND[kind].label}</span> : null}
      </div>
      {note ? <p className="type-body-s text-muted-foreground">{note}</p> : null}
      {error ? (
        <p role="alert" className="type-body-s text-destructive">{error}</p>
      ) : null}
      {day?.movedTo ? (
        <Button type="button" variant="link" className="h-11 self-start px-0" onClick={() => onGo(day.movedTo!)}>
          Moved to {formatDay(fromIso(day.movedTo))}
        </Button>
      ) : null}

      {coming && meals === undefined ? <div aria-hidden className="h-24 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" /> : null}
      {coming && meals?.length ? <DayFood meals={meals} /> : null}

      {closed ? null : <div className="flex gap-2 max-md:fixed max-md:inset-x-3 max-md:bottom-[calc(var(--tabbar-h,4rem)+1.5rem+env(safe-area-inset-bottom))] max-md:z-30 max-md:h-14 max-md:items-center max-md:transition-[bottom] max-md:duration-300 motion-reduce:transition-none">
        {canChange ? (
          <>
            {/* One button that flips: after Pause it reads Resume, in the same place. */}
            <Button type="button" variant="ghost" className={cn(ACTION, "flex-1", day!.canResume ? "c-liquid-tint" : "c-liquid")} disabled={busy !== null} onClick={() => change(day!.canResume ? "resume" : "pause")}>
              {day!.canResume ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />}
              {busy === "pause" || busy === "resume" ? "Saving" : day!.canResume ? "Resume" : "Pause"}
            </Button>
            <Button type="button" variant="ghost" className={cn(ACTION, "c-liquid flex-1")} disabled={busy !== null || moveTo.length === 0} onClick={() => moving.show(true)}>
              <CalendarArrowUp aria-hidden className="size-4" />
              Move
            </Button>
          </>
        ) : null}
        <Button type="button" variant="ghost" className={cn(ACTION, "c-liquid flex-1")} onClick={() => editing.show(true)}>
          <UtensilsCrossed aria-hidden className="size-4" />
          Edit meal
        </Button>
      </div>}

      {editing.turn ? (
        <MealSheet
          key={editing.turn}
          orderId={detail.id}
          date={date}
          meals={meals}
          blocked={blocked}
          onResume={day?.canResume ? () => { editing.hide(); void change("resume"); } : undefined}
          onMove={day?.status === "paused" && canMove ? () => { editing.hide(); moving.show(true); } : undefined}
          open={editing.open}
          onClose={editing.hide}
          onChanged={reload}
        />
      ) : null}

      {moving.turn ? (
        <MoveSheet key={moving.turn} open={moving.open} date={date} today={today} targets={moveTo} lastDate={lastDate} busy={busy !== null} error={error} onClose={moving.hide} onMove={(to) => change("move", to)} />
      ) : null}
    </section>
  );
}
