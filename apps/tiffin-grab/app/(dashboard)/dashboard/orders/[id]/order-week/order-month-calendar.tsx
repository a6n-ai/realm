"use client";

import { isCutoffPassed } from "@/lib/dates/cutoff";
import { useMemo, useState } from "react";
import { Truck } from "lucide-react";
import { Listbox, ListboxGroup, ListboxGroupLabel, ListboxItem } from "@ui-sdk/react/listbox";
import { Button } from "@foundry/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@foundry/ui/toggle-group";
import { EventCalendar, useEventCalendarNavigation } from "@foundry/design-system/event-calendar/event-calendar";
import { EventCalendarContent } from "@foundry/design-system/event-calendar/event-calendar-content";
import { EventCalendarNav } from "@foundry/design-system/event-calendar/event-calendar-nav";
import type { CalendarEvent } from "@foundry/design-system/event-calendar/event-calendar-types";
import { LABEL_STATUS } from "@/lib/deliveries/label-status";
import { STATUS_COLOR, STATUS_LABEL, deliveryTripState, type DeliveryStatus } from "@/lib/deliveries/status";
import type { Agenda, AgendaDot } from "@/lib/deliveries/view/week";
import { humanDate, type Unit } from "@/lib/deliveries/view";
import { unitCount } from "@/lib/orders/ordering";
import { addDaysIso, isoToLocalDate, localIso } from "@foundry/commons/util/dates";

// The statuses staff set in the delivery status dropdown, which splits two the customer strip merges:
// past the cutoff an unconfirmed day is awaiting confirmation, and a driver-failed drop is not an admin hold.
export type BoxStatus = DeliveryStatus | "awaiting" | "not-delivered";
export const BOX_COLOR: Record<BoxStatus, string> = { ...STATUS_COLOR, awaiting: "#8b5cf6", "not-delivered": "#b91c1c" };
// Staff wording: a held day reads "On hold" and a combined one "Moved" (the customer kit says "Not delivered" / "Combined").
export const BOX_LABEL: Record<BoxStatus, string> = {
  ...STATUS_LABEL,
  awaiting: LABEL_STATUS.awaitingConfirmation,
  hold: LABEL_STATUS.onHold,
  "not-delivered": LABEL_STATUS.notDelivered,
  combined: "Moved",
};

// Chips are narrow: the two long labels get a short form there; the panel keeps the full words.
const CHIP_LABEL: Partial<Record<BoxStatus, string>> = { awaiting: "To confirm", "not-delivered": "Missed" };

export function boxStatus(d: AgendaDot, now: number): BoxStatus {
  const s = deliveryTripState(d);
  if (s === "hold") return d.optimoCompletionStatus === "failed" ? "not-delivered" : "hold";
  return s === "upcoming" && isCutoffPassed(d.cutoffAt, now) ? "awaiting" : s;
}


/**
 * The whole plan as a month calendar, the Deliveries tab's only navigator. Read-only on purpose:
 * every change goes through the day panel's sheets, which own the cutoff and hold-day rules.
 */
type CalendarMode = "month" | "deliveries";
type DeliveryDay = { date: string; units: number; status: BoxStatus };

const MONTH_LABEL = new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (iso: string) => MONTH_LABEL.format(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, 1));

export function deliveryDays(agenda: Agenda, now: number): DeliveryDay[] {
  return Object.keys(agenda)
    .sort()
    .flatMap((date) => {
      const trucks = agenda[date].filter((d) => d.truck);
      const units = trucks.reduce((n, d) => n + d.units, 0);
      return units > 0 ? [{ date, units, status: boxStatus(trucks[0], now) }] : [];
    });
}

export function lastTiffinDay(agenda: Agenda): string | null {
  return Object.keys(agenda).filter((d) => agenda[d].length > 0).sort().at(-1) ?? null;
}

function CalendarToolbar({ mode, onMode, lastDay, onPickDay, unit }: {
  unit: Unit;
  mode: CalendarMode;
  onMode: (mode: CalendarMode) => void;
  lastDay: string | null;
  onPickDay: (iso: string) => void;
}) {
  const { goTo } = useEventCalendarNavigation();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
      <ToggleGroup type="single" variant="outline" size="sm" aria-label="Calendar view" value={mode} onValueChange={(v) => v && onMode(v as CalendarMode)}>
        <ToggleGroupItem value="month">Month</ToggleGroupItem>
        <ToggleGroupItem value="deliveries">Delivery days</ToggleGroupItem>
      </ToggleGroup>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!lastDay}
        onClick={() => {
          if (!lastDay) return;
          goTo(isoToLocalDate(lastDay));
          onPickDay(lastDay);
        }}
      >
        Last {unit === "meal" ? "delivery" : "tiffin"}{lastDay && <span className="text-muted-foreground tabular-nums">{humanDate(lastDay)}</span>}
      </Button>
    </div>
  );
}

function DeliveryDaysList({ days, selectedDay, onPickDay, unit }: { days: DeliveryDay[]; selectedDay: string | null; onPickDay: (iso: string) => void; unit: Unit }) {
  const { goTo } = useEventCalendarNavigation();
  if (days.length === 0) return <p className="text-muted-foreground py-6 text-center text-sm">No delivery days on this plan yet.</p>;
  const months = days.reduce<{ month: string; days: DeliveryDay[] }[]>((acc, d) => {
    const month = d.date.slice(0, 7);
    if (acc.at(-1)?.month === month) acc.at(-1)!.days.push(d);
    else acc.push({ month, days: [d] });
    return acc;
  }, []);
  return (
    <Listbox
      aria-label="Delivery days"
      value={days.some((d) => d.date === selectedDay) ? selectedDay : null}
      onValueChange={(v) => {
        if (typeof v !== "string") return;
        goTo(isoToLocalDate(v));
        onPickDay(v);
      }}
      className="min-h-0 flex-1 overflow-y-auto outline-none"
    >
      {months.map((m) => (
        <ListboxGroup key={m.month}>
          <ListboxGroupLabel className="text-muted-foreground px-2 pt-3 pb-1 text-xs font-medium">
            {monthLabel(m.month)} · {m.days.length} {m.days.length === 1 ? "delivery" : "deliveries"}
          </ListboxGroupLabel>
          {m.days.map((d) => (
            <ListboxItem
              key={d.date}
              value={d.date}
              className="data-[highlighted]:bg-muted data-[selected]:bg-primary/10 flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm transition-colors"
            >
              <span className="w-28 font-medium tabular-nums">{humanDate(d.date)}</span>
              <span className="text-muted-foreground inline-flex items-center gap-1 tabular-nums">
                <Truck className="size-3.5" aria-hidden />
                {unitCount(d.units, unit)}
              </span>
              <span className="ml-auto inline-flex items-center gap-1.5 text-xs">
                <span className="size-2 rounded-full" style={{ backgroundColor: BOX_COLOR[d.status] }} aria-hidden />
                {BOX_LABEL[d.status]}
              </span>
            </ListboxItem>
          ))}
        </ListboxGroup>
      ))}
    </Listbox>
  );
}

export function OrderMonthCalendar({ agenda, focus, selectedDay, now, onPickDay, unit = "tiffin", sundayWeek = false }: {
  agenda: Agenda;
  /** The day the calendar opens on. */
  focus: string;
  /** Highlighted as the panel's day. */
  selectedDay: string | null;
  now: number;
  onPickDay: (iso: string) => void;
  unit?: Unit;
  /** The plan's week runs Sunday to Saturday (meal plans). */
  sundayWeek?: boolean;
}) {
  const [mode, setMode] = useState<CalendarMode>("month");
  const days = useMemo(() => deliveryDays(agenda, now), [agenda, now]);
  const lastDay = useMemo(() => lastTiffinDay(agenda), [agenda]);
  const events = useMemo<CalendarEvent<{ date: string }>[]>(
    () =>
      Object.entries(agenda).flatMap(([date, dots]) =>
        dots.map((d, i) => {
          const s = boxStatus(d, now);
          return {
            id: `${date}-${i}`,
            title: CHIP_LABEL[s] ?? BOX_LABEL[s],
            start: isoToLocalDate(date),
            end: isoToLocalDate(addDaysIso(date, 1)),
            allDay: true,
            color: BOX_COLOR[s],
            readOnly: true,
            data: { date },
          };
        }),
      ),
    [agenda, now],
  );
  // Occurrence keys are `${id}::${startISO}`; selecting the day's chips marks the panel's day on the grid.
  const selection = useMemo(
    () => ({ eventKeys: events.filter((e) => e.data?.date === selectedDay).map((e) => `${e.id}::${e.start.toISOString()}`), slot: null }),
    [events, selectedDay],
  );

  return (
    <EventCalendar
      events={events}
      selection={selection}
      defaultDate={isoToLocalDate(focus)}
      views={["month"]}
      weekStartsOn={sundayWeek ? 0 : 1}
      defaultInteractions={{ drag: false, resize: false, selectSlot: false }}
      showDayAddButton={false}
      dayClassName={(day) => (localIso(day) === selectedDay ? "bg-primary/10 ring-2 ring-inset ring-primary" : undefined)}
      onEventClick={(occ) => onPickDay(occ.event.data!.date)}
      // Any day is selectable; one with nothing planned opens the panel's empty state.
      onSlotClick={(slot) => onPickDay(localIso(slot.date))}
      classNames={{ monthCell: "cursor-pointer" }}
      // The chip is the status; the cell's free space under it says whether a truck comes and with how many tiffins.
      renderMonthCell={({ day, defaultContent }) => {
        const units = (agenda[localIso(day)] ?? []).filter((d) => d.truck).reduce((n, d) => n + d.units, 0);
        return units > 0 ? (
          <>
            {defaultContent}
            {/* Same row box as the day number (h-5, pb-1.5) so the two sit on one line. */}
            <span className="text-muted-foreground pointer-events-none absolute bottom-1.5 left-2 inline-flex h-5 items-center gap-1 tabular-nums" aria-label={`Delivery, ${unitCount(units, unit)}`}>
              <Truck className="size-3.5" aria-hidden />
              {units}
            </span>
          </>
        ) : defaultContent;
      }}
      className="min-h-0 flex-1"
    >
      <CalendarToolbar mode={mode} onMode={setMode} lastDay={lastDay} onPickDay={onPickDay} unit={unit} />
      {mode === "deliveries" ? (
        <DeliveryDaysList days={days} selectedDay={selectedDay} onPickDay={onPickDay} unit={unit} />
      ) : (
        <>
          <EventCalendarNav showViewSwitcher={false} />
          <EventCalendarContent />
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pt-2 text-xs">
            <span className="inline-flex items-center gap-1"><Truck className="size-3.5" aria-hidden />{`Delivery day, with the number of ${unit}s it brings`}</span>
            <span>Days with a chip but no truck are eaten from an earlier delivery.</span>
          </p>
        </>
      )}
    </EventCalendar>
  );
}
