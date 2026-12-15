import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { cn } from "@foundry/ui/cn";
import { FormError } from "@foundry/ui/admin/form-error";
import { Panel } from "@foundry/ui/admin/panel";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { useRouter } from "@tanstack/react-router";
import { ChefHatIcon } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { cycleDates } from "../../lib/kitchen/cycle";
import { MENU_ERRORS } from "./add-dish-dialog";
import { MAX_CALENDAR_WEEKS } from "../../lib/menu/schemas";
import type { Calendar, CalendarDay, CalendarItem, CalendarWeek, Missing } from "../../lib/menu/service";
import { fromIso } from "../../lib/plan-builder";
import { TAB_LINK } from "../link-class";
import { EmptyState } from "../page/empty-state";
import { DateNav } from "./date-nav";
import { VegMark } from "./format";
import { Gaps, ReleaseWeekDialog, useWeekActions } from "./week-actions";

const TO = "/app/staff/kitchen";
const utc = { timeZone: "UTC" } as const;
const head = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", ...utc });
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...utc });
const full = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", ...utc });
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", ...utc });
const year = new Intl.DateTimeFormat("en-GB", { year: "numeric", ...utc });
const fmt = (f: Intl.DateTimeFormat, date: string) => f.format(fromIso(date));

/** "14 to 20 Dec", or "28 Dec to 3 Jan" across a month. */
function weekRange(week: CalendarWeek) {
  const [a, b] = [week.days[0]!.date, week.days[6]!.date];
  return fmt(dayMonth, a).split(" ")[1] === fmt(dayMonth, b).split(" ")[1] ? `${fromIso(a).getUTCDate()} to ${fmt(dayMonth, b)}` : `${fmt(dayMonth, a)} to ${fmt(dayMonth, b)}`;
}

const STATUS = { released: "Released", draft: "Draft" } as const;

export function ViewSwitch({ view, date }: { view: "calendar" | "day"; date?: string }) {
  return (
    <nav aria-label="Menu view" className="flex items-center gap-1 print:hidden">
      <ConsoleLink to={TO} search={{ date }} data-active={view === "calendar"} aria-current={view === "calendar" ? "page" : undefined} className={TAB_LINK}>
        Calendar
      </ConsoleLink>
      <ConsoleLink to={TO} search={{ view: "day", date }} data-active={view === "day"} aria-current={view === "day" ? "page" : undefined} className={TAB_LINK}>
        Day
      </ConsoleLink>
    </nav>
  );
}

export function MenuCalendar({ calendar, canEdit, date }: { calendar: Calendar; canEdit: boolean; date?: string }) {
  const router = useRouter();
  const actions = useWeekActions();
  const [releasing, setReleasing] = useState<string | null>(null);
  const shown = calendar.weeks.length;
  const noDishes = calendar.categories.length === 0;

  return (
    <div className="grid grid-cols-1 gap-4 pb-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4">
        <DateNav to={TO} date={date ?? calendar.weeks[0]!.weekStart} step={7} noun="week" currentLabel="This week" keep={shown > 4 ? { weeks: shown } : undefined} />
        <ViewSwitch view="calendar" date={date} />
      </div>
      <CyclePanel calendar={calendar} canEdit={canEdit} />
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <VegMark veg /> Vegetarian
        </span>
        <span className="inline-flex items-center gap-1.5">
          <VegMark veg={false} /> Non-vegetarian
        </span>
        <span className="inline-flex items-center gap-1.5">
          <DefaultDot /> Default dish
        </span>
      </p>
      {actions.error && actions.error !== MENU_ERRORS.incomplete ? (
        <div className="px-4">
          <FormError error={actions.error} />
        </div>
      ) : null}
      {calendar.weeks.map((week) => (
        <WeekBlock
          key={week.weekStart}
          week={week}
          calendar={calendar}
          canEdit={canEdit}
          noDishes={noDishes}
          pending={actions.pending}
          gaps={actions.refused?.weekStart === week.weekStart ? actions.refused.missing : []}
          onFill={() => void actions.fill(week.weekStart)}
          onRelease={() => setReleasing(week.weekStart)}
        />
      ))}
      {shown < MAX_CALENDAR_WEEKS ? (
        <div className="px-4">
          <Button variant="outline" onClick={() => void router.navigate({ to: "/app/staff/kitchen", search: { date, weeks: Math.min(shown + 4, MAX_CALENDAR_WEEKS) }, resetScroll: false })}>
            Show 4 more weeks
          </Button>
        </div>
      ) : null}
      {releasing ? <ReleaseWeekDialog onOpenChange={(open) => !open && setReleasing(null)} onConfirm={() => actions.release(releasing)} /> : null}
    </div>
  );
}

function WeekBlock({
  week,
  calendar,
  canEdit,
  noDishes,
  pending,
  gaps,
  onFill,
  onRelease,
}: {
  week: CalendarWeek;
  calendar: Calendar;
  canEdit: boolean;
  noDishes: boolean;
  pending: boolean;
  gaps: Missing[];
  onFill: () => void;
  onRelease: () => void;
}) {
  const preview = week.status === null;
  const hasToday = week.days.some((d) => d.date === calendar.today);
  // A category is a row when the week serves it; a week with nothing yet keeps every row, so its shape is clear.
  const used = calendar.categories.filter((c) => week.days.some((d) => d.items.some((i) => i.category === c.key)));
  const rows = used.length ? used : calendar.categories;
  const editDate = hasToday ? calendar.today : week.weekStart;

  return (
    <Panel>
      <section aria-label={`Week of ${weekRange(week)}`}>
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
            {weekRange(week)}
            <Badge variant={week.status === "released" ? "secondary" : "outline"}>{week.status ? STATUS[week.status] : "Not filled"}</Badge>
            {hasToday ? <span className="text-xs font-normal text-muted-foreground">This week</span> : null}
          </h2>
          <div className="flex items-center gap-2">
            <ConsoleLink to={TO} search={{ view: "day", date: editDate }} className={cn(TAB_LINK, "border")}>
              Edit week
            </ConsoleLink>
            {canEdit && preview && !noDishes ? (
              <Button size="sm" disabled={pending} onClick={onFill}>
                Fill week
              </Button>
            ) : null}
            {canEdit && week.status === "draft" ? (
              <Button size="sm" disabled={pending} onClick={onRelease}>
                Release
              </Button>
            ) : null}
          </div>
        </header>
        {gaps.length ? <Gaps missing={gaps} released={false} inset /> : null}
        {noDishes ? (
          <EmptyState icon={ChefHatIcon} title="No dishes yet" description="Import the workbook or add dishes in the catalog first." />
        ) : (
          <div className={cn("border-t", preview && "border-dashed bg-muted/30")}>
            {preview ? <p className="px-4 pt-3 text-xs text-muted-foreground">Preview from the cycle. This is what Fill week will create; nothing is saved yet.</p> : null}
            <WeekGrid week={week} rows={rows} today={calendar.today} preview={preview} />
          </div>
        )}
      </section>
    </Panel>
  );
}

function DefaultDot() {
  return <span role="img" aria-label="Default dish" className="inline-block size-1.5 shrink-0 rounded-full bg-foreground" />;
}

function Dishes({ items, labelled }: { items: CalendarItem[]; labelled?: boolean }) {
  if (!items.length) return <span className="text-muted-foreground">-</span>;
  return (
    <ul className="grid gap-1.5">
      {items.map((i) => (
        <li key={i.code} className="flex items-start gap-1.5">
          <span className="mt-[3px]">
            <VegMark veg={i.veg} />
          </span>
          <span className="min-w-0 break-words">
            {i.isDefault && !labelled ? (
              // The dot stays with the last word, so it never sits alone on a line.
              <>
                {i.name.slice(0, i.name.lastIndexOf(" ") + 1)}
                <span className="whitespace-nowrap">
                  {i.name.slice(i.name.lastIndexOf(" ") + 1)}
                  <span className="ml-1.5 inline-block align-middle">
                    <DefaultDot />
                  </span>
                </span>
              </>
            ) : (
              i.name
            )}
            {i.isDefault && labelled ? <span className="ml-1.5 text-xs text-muted-foreground">Default</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DayHead({ day, today }: { day: CalendarDay; today: boolean }) {
  return (
    <>
      <span className="font-medium">{fmt(head, day.date)}</span>
      <span className="mt-1 flex flex-wrap items-center gap-1">
        <Badge variant="outline">Day {day.cycleDay}</Badge>
        {today ? <span className="text-xs text-foreground">Today</span> : null}
        {day.delivery ? null : <span className="text-xs font-normal text-muted-foreground">No delivery</span>}
      </span>
    </>
  );
}

function WeekGrid({ week, rows, today, preview }: { week: CalendarWeek; rows: { key: string; label: string }[]; today: string; preview: boolean }) {
  const itemsOf = (d: CalendarDay, key: string) => d.items.filter((i) => i.category === key);
  return (
    <>
      <div className="hidden overflow-x-auto sm:block">
        <table className={cn("w-full table-fixed border-collapse text-sm", preview && "text-muted-foreground")}>
          <thead>
            <tr>
              <th scope="col" className="w-24 px-3 py-2 text-left align-top text-xs font-normal text-muted-foreground">
                Meal
              </th>
              {week.days.map((d) => (
                <th key={d.date} scope="col" aria-current={d.date === today ? "date" : undefined} className={cn("border-l px-2 py-2 text-left align-top", d.date === today && "bg-muted", !d.delivery && "text-muted-foreground")}>
                  <DayHead day={d} today={d.date === today} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.key} className="border-t">
                <th scope="row" className="px-3 py-2 text-left align-top text-xs font-medium text-muted-foreground">
                  {c.label}
                </th>
                {week.days.map((d) => (
                  <td key={d.date} className={cn("border-l px-2 py-2 align-top", d.date === today && "bg-muted", !d.delivery && !d.items.length && "bg-muted/40")}>
                    <Dishes items={itemsOf(d, c.key)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-2 p-3 sm:hidden">
        {week.days.map((d) => (
          <article key={d.date} aria-current={d.date === today ? "date" : undefined} className={cn("rounded-lg border bg-card p-3 text-sm", preview && "border-dashed", d.date === today && "border-foreground/50")}>
            <header className="flex flex-wrap items-center gap-2">
              <h3 className="font-medium">{fmt(head, d.date)}</h3>
              <Badge variant="outline">Day {d.cycleDay}</Badge>
              {d.date === today ? <span className="text-xs">Today</span> : null}
              {d.delivery ? null : <span className="text-xs text-muted-foreground">No delivery</span>}
            </header>
            {d.delivery || d.items.length ? (
              <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-2">
                {rows.map((c) => (
                  <Fragment key={c.key}>
                    <dt className="text-xs font-medium text-muted-foreground">{c.label}</dt>
                    <dd className={preview ? "text-muted-foreground" : undefined}>
                      <Dishes items={itemsOf(d, c.key)} labelled />
                    </dd>
                  </Fragment>
                ))}
              </dl>
            ) : null}
          </article>
        ))}
      </div>
    </>
  );
}

function CyclePanel({ calendar, canEdit }: { calendar: Calendar; canEdit: boolean }) {
  const { cycleStart, cycleDays, todayCycleDay, today } = calendar;
  // Closed on phones, open on wider screens; the first paint follows the CSS, then a tap decides.
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => setOpen(window.matchMedia("(min-width: 640px)").matches), []);
  const rows = Array.from({ length: cycleDays }, (_, i) => {
    const dates = cycleDates(i + 1, today, cycleStart, cycleDays);
    return { day: i + 1, dates, weekday: cycleDays % 7 === 0 ? fmt(weekday, dates[0]!) : "Varies" };
  });
  const half = Math.ceil(rows.length / 2);
  const sameYear = (d: string) => fmt(year, d) === fmt(year, today);
  return (
    <Panel>
      <section aria-label="Menu cycle" className="grid gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">
            Day 1 is {fmt(full, cycleStart)}, cycle of {cycleDays} days. Today is day {todayCycleDay}.
          </p>
          <div className="flex items-center gap-2">
            {canEdit ? (
              <ConsoleLink to="/app/staff/settings/kitchen" className="text-sm text-(--link) underline-offset-4 hover:underline">
                Change in Settings &gt; Kitchen
              </ConsoleLink>
            ) : null}
            <Button size="sm" variant="outline" aria-expanded={open ?? undefined} aria-controls="cycle-days" onClick={() => setOpen(!open)}>
              {open ? "Hide days" : "Show days"}
            </Button>
          </div>
        </div>
        <div id="cycle-days" className={cn("gap-x-6 gap-y-4 lg:grid-cols-2", open === null ? "hidden sm:grid" : open ? "grid" : "hidden")}>
          {[rows.slice(0, half), rows.slice(half)].map((chunk, k) =>
            chunk.length ? (
              <table key={k} className="w-full border-collapse text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-1 pr-3 font-normal">
                      Cycle day
                    </th>
                    <th scope="col" className="py-1 pr-3 font-normal">
                      Weekday
                    </th>
                    <th scope="col" className="py-1 font-normal">
                      Next dates
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {chunk.map((r) => (
                    <tr key={r.day} className={cn("border-t", r.day === todayCycleDay && "bg-muted font-medium")}>
                      <td className="py-1 pr-3">Day {r.day}</td>
                      <td className="py-1 pr-3">{r.weekday}</td>
                      <td className="py-1">{r.dates.map((d) => (sameYear(d) ? fmt(dayMonth, d) : `${fmt(dayMonth, d)} ${fmt(year, d)}`)).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null,
          )}
        </div>
      </section>
    </Panel>
  );
}
