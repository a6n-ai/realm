import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { ChevronLeft, ChevronRight, Truck } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { formatDay, fromIso } from "../../../lib/plan-builder";
import { mondayOf, part, shift, shortDate } from "./dates";

export const FOCUS = "focus-visible:outline-2 focus-visible:outline-ring";
export type StripDay = { label: string; dot?: string; truck?: boolean; disabled?: boolean };

/** One week of days: swipe or arrows to page, tap to pick. */
export function DayStrip({ week, onWeek, first, last, today, selected, onPick, day, extra }: {
  week: string;
  onWeek: (monday: string) => void;
  first: string;
  last: string;
  today: string;
  selected: string | null;
  onPick: (date: string) => void;
  day: (date: string) => StripDay;
  extra?: ReactNode;
}) {
  const days = Array.from({ length: 7 }, (_, i) => shift(week, i));
  const grid = useRef<HTMLDivElement>(null);
  const shown = useRef(week);
  const from = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = grid.current;
    const before = shown.current;
    shown.current = week;
    if (!el?.animate || before === week || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    el.animate([{ transform: `translateX(${week > before ? 32 : -32}px)`, opacity: 0.2 }, { transform: "none", opacity: 1 }], { duration: 260, easing: "cubic-bezier(0.22,1,0.36,1)" });
  }, [week]);

  const page = (by: 1 | -1) => {
    if (by < 0 ? week <= first : week >= last) return;
    onWeek(shift(week, 7 * by));
  };

  return (
    <div className="flex flex-col gap-2 overflow-x-clip">
      <div className="flex items-center justify-between gap-2">
        <h2 className="pl-1 type-overline font-semibold text-muted-foreground">
          {shortDate(week)} - {shortDate(days[6]!)}
          {week === mondayOf(today) ? " · This week" : ""}
        </h2>
        <span className="flex items-center">
          {extra}
          <Button type="button" variant="ghost" className="size-11 rounded-full p-0" aria-label="Previous week" disabled={week <= first} onClick={() => page(-1)}>
            <ChevronLeft aria-hidden className="size-5" />
          </Button>
          <Button type="button" variant="ghost" className="size-11 rounded-full p-0" aria-label="Next week" disabled={week >= last} onClick={() => page(1)}>
            <ChevronRight aria-hidden className="size-5" />
          </Button>
        </span>
      </div>
      <div
        ref={grid}
        className="grid grid-cols-7 gap-1 [touch-action:pan-y]"
        onPointerDown={(e) => (from.current = e.clientX)}
        onPointerUp={(e) => {
          const moved = from.current === null ? 0 : e.clientX - from.current;
          from.current = null;
          if (Math.abs(moved) > 48) page(moved < 0 ? 1 : -1);
        }}
      >
        {days.map((date) => {
          const d = day(date);
          return (
            <button
              key={date}
              type="button"
              aria-pressed={selected === date}
              aria-label={`${formatDay(fromIso(date))}, ${d.label}`}
              disabled={d.disabled}
              onClick={() => onPick(date)}
              className={cn(FOCUS, "flex flex-col items-center gap-1 rounded-2xl py-2 transition-[background-color,transform] active:scale-95 aria-pressed:bg-tint disabled:opacity-35 motion-reduce:transition-none", !d.disabled && date < today && selected !== date && "opacity-50")}
            >
              <span className="type-caption font-semibold uppercase text-muted-foreground">{part(date, { weekday: "short" })}</span>
              <span className={cn("grid size-8 place-items-center rounded-full type-body-s font-semibold tabular-nums", date === today && "ring-2 ring-brand")}>{Number(date.slice(8))}</span>
              <span aria-hidden className={cn("size-1.5 rounded-full", d.dot ?? "bg-transparent")} />
              <span aria-hidden className="flex h-4 items-center">{d.truck ? <Truck className="size-4 text-brand" /> : null}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
