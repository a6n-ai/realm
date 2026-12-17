import { Badge } from "@foundry/ui/admin/badge";
import { Button, buttonVariants } from "@foundry/ui/admin/button";
import { cn } from "@foundry/ui/cn";
import { FormError } from "@foundry/ui/admin/form-error";
import { Panel } from "@foundry/ui/admin/panel";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { ChefHatIcon } from "lucide-react";
import { Fragment, useState } from "react";
import { cycleDates } from "../../lib/kitchen/cycle";
import { MENU_ERRORS } from "./add-dish-dialog";
import type { Calendar, CalendarDay, CalendarItem, CalendarWeek, Missing, WeekStatus } from "../../lib/menu/service";
import { addDays, fromIso, toIso } from "../../lib/plan-builder";
import { EmptyState } from "../page/empty-state";
import { DateNav } from "./date-nav";
import { PlanFilter } from "./plan-filter";
import { VegMark } from "./format";
import { Gaps, ReleaseWeekDialog, useWeekActions } from "./week-actions";

const TO = "/app/staff/kitchen";
const utc = { timeZone: "UTC" } as const;
const head = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", ...utc });
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...utc });
const full = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", ...utc });
const weekdayShort = new Intl.DateTimeFormat("en-GB", { weekday: "short", ...utc });
const dayNumber = new Intl.DateTimeFormat("en-GB", { day: "numeric", ...utc });
const year = new Intl.DateTimeFormat("en-GB", { year: "numeric", ...utc });
const fmt = (f: Intl.DateTimeFormat, date: string) => f.format(fromIso(date));

/** "14 to 20 Dec", or "28 Dec to 3 Jan" across a month; with the year, "14 to 20 Dec 2026". */
function weekRange(weekStart: string, withYear = false) {
  const end = toIso(addDays(fromIso(weekStart), 6));
  const [a, b] = [fmt(dayMonth, weekStart), fmt(dayMonth, end)];
  const range = a.split(" ")[1] === b.split(" ")[1] ? `${fromIso(weekStart).getUTCDate()} to ${b}` : `${a} to ${b}`;
  return withYear ? `${range} ${fmt(year, end)}` : range;
}

const STATUS = { released: "Released", draft: "Draft" } as const;
const statusText = (status: WeekStatus["status"]) => (status ? STATUS[status] : "Not filled");

export function ViewSwitch({ view, date, plan }: { view: "calendar" | "day"; date?: string; plan?: string }) {
  const segment = "inline-flex h-full flex-1 items-center justify-center rounded-md px-4 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-background data-[active=true]:font-medium data-[active=true]:text-foreground data-[active=true]:shadow-sm sm:flex-none";
  return (
    <nav aria-label="Menu view" className="flex h-9 w-full items-center gap-0.5 rounded-lg border bg-muted p-0.5 print:hidden sm:w-auto">
      <ConsoleLink to={TO} search={{ date, plan }} data-active={view === "calendar"} aria-current={view === "calendar" ? "page" : undefined} className={segment}>
        Calendar
      </ConsoleLink>
      <ConsoleLink to={TO} search={{ view: "day", date, plan }} data-active={view === "day"} aria-current={view === "day" ? "page" : undefined} className={segment}>
        Day
      </ConsoleLink>
    </nav>
  );
}

export function MenuCalendar({ calendar, strip, canEdit, date, plan }: { calendar: Calendar; strip: WeekStatus[]; canEdit: boolean; date?: string; plan?: string }) {
  const actions = useWeekActions();
  const [releasing, setReleasing] = useState<string | null>(null);
  const week = calendar.weeks[0]!;

  return (
    <div className="grid grid-cols-1 gap-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4">
        <DateNav to={TO} date={date ?? week.weekStart} step={7} noun="week" currentLabel="This week" label={weekRange(week.weekStart, true)} keep={{ plan }} />
        <div className="flex flex-wrap items-center gap-2">
          <PlanFilter plans={calendar.plans} plan={plan} date={date} />
          <ViewSwitch view="calendar" date={date} plan={plan} />
        </div>
      </div>
      <WeekStrip strip={strip} selected={week.weekStart} plan={plan} />
      <CycleSummary calendar={calendar} canEdit={canEdit} />
      {actions.error && actions.error !== MENU_ERRORS.incomplete ? (
        <div className="px-4">
          <FormError error={actions.error} />
        </div>
      ) : null}
      <WeekBlock
        week={week}
        calendar={calendar}
        plan={plan}
        canEdit={canEdit}
        pending={actions.pending}
        gaps={actions.refused?.weekStart === week.weekStart ? actions.refused.missing : []}
        onFill={() => void actions.fill(week.weekStart)}
        onFillGaps={() => void actions.fillGaps(week.weekStart)}
        onRelease={() => setReleasing(week.weekStart)}
      />
      {releasing ? <ReleaseWeekDialog onOpenChange={(open) => !open && setReleasing(null)} onConfirm={() => actions.release(releasing)} /> : null}
    </div>
  );
}

/** This week and the next five, as equal chips with their status. */
function WeekStrip({ strip, selected, plan }: { strip: WeekStatus[]; selected: string; plan?: string }) {
  return (
    <nav aria-label="Weeks" className="grid auto-cols-[minmax(9.5rem,1fr)] grid-flow-col gap-2 overflow-x-auto px-4 pb-1 print:hidden">
      {strip.map((w, i) => (
        <ConsoleLink
          key={w.weekStart}
          to={TO}
          search={{ date: w.weekStart, plan }}
          aria-current={w.weekStart === selected ? "page" : undefined}
          data-active={w.weekStart === selected}
          className="flex flex-col items-center gap-1 rounded-lg border px-3 py-2 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:border-foreground data-[active=true]:bg-muted"
        >
          <span className="whitespace-nowrap font-medium">{weekRange(w.weekStart)}</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
            <span aria-hidden className={cn("size-1.5 rounded-full", w.status === "released" ? "bg-ok" : w.status === "draft" ? "bg-warn" : "border border-muted-foreground")} />
            {statusText(w.status)}
            {i === 0 ? " · This week" : ""}
          </span>
        </ConsoleLink>
      ))}
    </nav>
  );
}

function CycleSummary({ calendar, canEdit }: { calendar: Calendar; canEdit: boolean }) {
  const { cycleStart, cycleDays, todayCycleDay, today } = calendar;
  const [open, setOpen] = useState(false);
  const sameYear = (d: string) => fmt(year, d) === fmt(year, today);
  const rows = Array.from({ length: cycleDays }, (_, i) => {
    const dates = cycleDates(i + 1, today, cycleStart, cycleDays, 2);
    return { day: i + 1, dates, weekday: cycleDays % 7 === 0 ? fmt(weekdayShort, dates[0]!) : "Varies" };
  });
  return (
    <section aria-label="Menu cycle" className="flex flex-wrap items-center justify-between gap-2 px-4">
      <p className="text-sm text-muted-foreground">
        Cycle: day 1 is {fmt(full, cycleStart)}, {cycleDays} days, today is day {todayCycleDay}
      </p>
      <Button variant="secondary" size="small" onClick={() => setOpen(true)}>
        Cycle table
      </Button>
      {open ? (
        <ResponsiveDialog open onOpenChange={setOpen} title="Menu cycle" description={`Day 1 is ${fmt(full, cycleStart)}. The cycle is ${cycleDays} days; today is day ${todayCycleDay}.`}>
          <div className="grid gap-3">
            <ul className="grid max-h-[55vh] gap-0 overflow-y-auto rounded-lg border text-sm">
              {rows.map((r) => (
                <li key={r.day} className={cn("grid grid-cols-[4.5rem_3rem_1fr] items-baseline gap-2 border-t px-3 py-2 first:border-t-0", r.day === todayCycleDay && "bg-muted font-medium")}>
                  <span>Day {r.day}</span>
                  <span className="text-muted-foreground">{r.weekday}</span>
                  <span>{r.dates.map((d) => (sameYear(d) ? fmt(dayMonth, d) : `${fmt(dayMonth, d)} ${fmt(year, d)}`)).join(", ")}</span>
                </li>
              ))}
            </ul>
            {canEdit ? (
              <ConsoleLink to="/app/staff/settings/kitchen" className="text-sm text-(--link) underline-offset-4 hover:underline">
                Change in Settings &gt; Kitchen
              </ConsoleLink>
            ) : null}
          </div>
        </ResponsiveDialog>
      ) : null}
    </section>
  );
}

function WeekBlock({
  week,
  calendar,
  plan,
  canEdit,
  pending,
  gaps,
  onFill,
  onFillGaps,
  onRelease,
}: {
  week: CalendarWeek;
  calendar: Calendar;
  plan?: string;
  canEdit: boolean;
  pending: boolean;
  gaps: Missing[];
  onFill: () => void;
  onFillGaps: () => void;
  onRelease: () => void;
}) {
  const noDishes = calendar.categories.length === 0;
  const preview = week.status === null;
  const hasToday = week.days.some((d) => d.date === calendar.today);
  // A category is a row when the week serves it; a week with nothing yet keeps every row, so its shape is clear.
  const used = calendar.categories.filter((c) => week.days.some((d) => d.items.some((i) => i.category === c.key)));
  const rows = used.length ? used : calendar.categories;
  const editDate = hasToday ? calendar.today : week.weekStart;

  return (
    <Panel>
      <section aria-label={`Week of ${weekRange(week.weekStart)}`}>
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
            {weekRange(week.weekStart, true)}
            <Badge variant={week.status === "released" ? "secondary" : "outline"}>{statusText(week.status)}</Badge>
            {hasToday ? <span className="text-xs font-normal text-muted-foreground">This week</span> : null}
          </h2>
          <div className="flex items-center gap-2">
            <ConsoleLink to={TO} search={{ view: "day", date: editDate }} className={buttonVariants({ variant: "secondary", size: "medium" })}>
              Edit week
            </ConsoleLink>
            {canEdit && preview && !noDishes ? (
              <Button disabled={pending} onClick={onFill}>
                Fill week
              </Button>
            ) : null}
            {canEdit && week.status === "draft" ? (
              <Button disabled={pending} onClick={onRelease}>
                Release
              </Button>
            ) : null}
          </div>
        </header>
        {gaps.length ? <Gaps missing={gaps} released={week.status === "released"} inset pending={pending} onFill={canEdit ? onFillGaps : undefined} /> : null}
        {noDishes ? (
          <EmptyState icon={ChefHatIcon} title="No dishes yet" description="Import the workbook or add dishes in the catalog first." />
        ) : (
          <div className={cn("border-t", preview && "border-dashed bg-muted/30")}>
            {preview ? <p className="px-4 pt-3 text-xs text-muted-foreground">Preview from the cycle. This is what Fill week will create; nothing is saved yet.</p> : null}
            <WeekGrid week={week} rows={rows} today={calendar.today} preview={preview} plan={plan} />
            <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t px-4 py-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <VegMark veg /> Vegetarian
              </span>
              <span className="inline-flex items-center gap-1.5">
                <VegMark veg={false} /> Non-vegetarian
              </span>
              <span className="inline-flex items-center gap-1.5">
                <DefaultMark /> Default dish
              </span>
            </p>
          </div>
        )}
      </section>
    </Panel>
  );
}

function DefaultMark() {
  return <span role="img" aria-label="Default dish" className="inline-block h-3.5 w-3.5 shrink-0 rounded-[4px] border border-foreground/50 bg-muted" />;
}

// Each dish is its own cell. The veg mark sits in a slot one line high so it lines up on every dish; the default dish is told apart by a stronger border, a tinted fill and a medium weight, which takes no room from the name.
function Dishes({ items, labelled, gap }: { items: CalendarItem[]; labelled?: boolean; gap?: boolean }) {
  if (!items.length) return gap ? <span className="font-medium text-warn">No dish</span> : <span className="text-muted-foreground">-</span>;
  return (
    <ul className="grid grid-cols-1 gap-1.5">
      {items.map((i) => (
        <li key={i.code} title={i.name} className={cn("flex items-start gap-1.5 rounded-md border px-2 py-1.5 text-sm leading-snug", i.isDefault ? "border-foreground/40 bg-muted font-medium" : "bg-background")}>
          <span className="flex h-[1lh] shrink-0 items-center">
            <VegMark veg={i.veg} />
          </span>
          <span className="min-w-0 flex-1 hyphens-auto [overflow-wrap:anywhere]">
            {i.name}
            {i.isDefault && labelled ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">Default</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DayHead({ day, today }: { day: CalendarDay; today: boolean }) {
  return (
    <span className="grid justify-items-center gap-1">
      <span className="text-sm font-medium">{fmt(head, day.date)}</span>
      <Badge variant="outline">Day {day.cycleDay}</Badge>
      <span className={cn("h-4 text-xs font-normal leading-4", today ? "font-medium text-foreground" : "text-muted-foreground")}>{today ? "Today" : day.delivery ? "" : "No delivery"}</span>
    </span>
  );
}

function WeekGrid({ week, rows, today, preview, plan }: { week: CalendarWeek; rows: { key: string; label: string }[]; today: string; preview: boolean; plan?: string }) {
  const itemsOf = (d: CalendarDay, key: string) => d.items.filter((i) => i.category === key && (!plan || i.planKeys.includes(plan)));
  const gapOf = (d: CalendarDay, key: string) => Boolean(plan) && week.missing.some((m) => m.planKey === plan && m.date === d.date && m.category === key);
  const [picked, setPicked] = useState(week.days.some((d) => d.date === today) ? today : week.days[0]!.date);
  const shown = week.days.find((d) => d.date === picked) ?? week.days[0]!;
  const tint = (d: CalendarDay) => (d.date === today ? "bg-foreground/[0.05]" : !d.delivery ? "bg-muted/50 text-muted-foreground" : "");
  return (
    <>
      <div className="hidden overflow-x-auto lg:block">
        <table className={cn("w-full table-fixed border-collapse text-sm", preview && "text-muted-foreground")}>
          <colgroup>
            <col className="w-20" />
            {week.days.map((d) => (
              <col key={d.date} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="px-3 py-3 text-left align-top text-xs font-normal text-muted-foreground">
                Meal
              </th>
              {week.days.map((d) => (
                <th key={d.date} scope="col" aria-current={d.date === today ? "date" : undefined} className={cn("border-l px-2 py-3 text-center align-top font-normal", tint(d))}>
                  <DayHead day={d} today={d.date === today} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.key} className="h-20 border-t">
                <th scope="row" className="px-2.5 py-3 text-left align-top text-xs font-medium text-muted-foreground">
                  {c.label}
                </th>
                {week.days.map((d) => (
                  <td key={d.date} className={cn("border-l py-3 pr-3 pl-2 align-top", tint(d))}>
                    <Dishes items={itemsOf(d, c.key)} gap={gapOf(d, c.key)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-3 p-3 lg:hidden">
        <div role="group" aria-label="Day" className="grid grid-cols-7 gap-1">
          {week.days.map((d) => (
            <button
              key={d.date}
              type="button"
              aria-pressed={d.date === shown.date}
              onClick={() => setPicked(d.date)}
              className={cn(
                "grid justify-items-center gap-0.5 rounded-lg border py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                d.date === shown.date ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:bg-muted",
                !d.delivery && d.date !== shown.date && "bg-muted/50",
              )}
            >
              <span>{fmt(weekdayShort, d.date)}</span>
              <span className="text-sm font-medium">{fmt(dayNumber, d.date)}</span>
              <span aria-hidden className={cn("size-1 rounded-full", d.date === today ? "bg-current" : "bg-transparent")} />
            </button>
          ))}
        </div>
        <article aria-current={shown.date === today ? "date" : undefined} className={cn("rounded-lg border bg-card p-3 text-sm", preview && "border-dashed", shown.date === today && "border-foreground/50")}>
          <header className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{fmt(head, shown.date)}</h3>
            <Badge variant="outline">Day {shown.cycleDay}</Badge>
            {shown.date === today ? <span className="text-xs">Today</span> : null}
            {shown.delivery ? null : <span className="text-xs text-muted-foreground">No delivery</span>}
          </header>
          {shown.delivery || shown.items.length ? (
            <dl className="mt-3 grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-3">
              {rows.map((c) => (
                <Fragment key={c.key}>
                  <dt className="text-xs font-medium text-muted-foreground">{c.label}</dt>
                  <dd className={preview ? "text-muted-foreground" : undefined}>
                    <Dishes items={itemsOf(shown, c.key)} labelled gap={gapOf(shown, c.key)} />
                  </dd>
                </Fragment>
              ))}
            </dl>
          ) : null}
        </article>
      </div>
    </>
  );
}
