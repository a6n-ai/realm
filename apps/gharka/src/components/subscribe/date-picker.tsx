import { Button } from "@foundry/ui/button";
import { Calendar } from "@foundry/ui/calendar";
import { cn } from "@foundry/ui/cn";
import { Popover, PopoverContent, PopoverTrigger } from "@foundry/ui/popover";
import { useIsMobile } from "@foundry/ui/use-mobile";
import { CalendarIcon } from "lucide-react";
import { useState } from "react";

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(d);

/** The next four delivery days as cards; any later day is one field away. */
export function DatePicker({ days, today, value, min, isOpenIso, toIso, onPick }: { days: Date[]; today: Date; value: string | undefined; min: string; isOpenIso: (iso: string) => boolean; toIso: (d: Date) => string; onPick: (iso: string) => void }) {
  const away = (d: Date) => Math.round((d.getTime() - today.getTime()) / 86_400_000);
  const when = (d: Date) => (away(d) <= 0 ? "Today" : away(d) === 1 ? "Tomorrow" : `In ${away(d)} days`);
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const shown = days.slice(0, 4);
  const later = value && !shown.some((d) => toIso(d) === value) ? days.find((d) => toIso(d) === value) : undefined;
  const cards = [...shown, ...(later ? [later] : [])];
  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="First delivery" className="grid grid-cols-2 gap-3">
        {cards.map((d, i) => {
          const iso = toIso(d);
          const on = iso === value;
          return (
            <button
              key={iso}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={fmt(d, { weekday: "long", day: "numeric", month: "long" })}
              onClick={() => onPick(iso)}
              className={cn(
                "flex min-h-20 flex-col items-start justify-between rounded-[1.25rem] border p-3.5 text-left transition-[background-color,border-color,color,scale] duration-300 ease-(--ease-soft) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
                i === 4 && "col-span-2",
                on ? "border-ink bg-ink text-cream" : "border-border bg-card hover:border-ink/40",
              )}
            >
              <span className={cn("type-caption", on ? "text-on-dark-soft" : "text-muted-foreground")}>{i === 0 ? "Earliest, " + when(d).toLowerCase() : when(d)}</span>
              <span className="flex items-baseline gap-2">
                <span className="type-h3 font-bold">{fmt(d, { weekday: "short" })}</span>
                <span className="type-label font-medium tabular-nums">{fmt(d, { day: "numeric", month: "short" })}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="flex flex-col gap-0.5">
          <span className="type-label font-medium">Another date</span>
          <span className="type-caption text-muted-foreground">Choose any other start date</span>
        </span>
        {isMobile === false ? (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={<Button type="button" variant="outline" className="h-11 gap-2 rounded-full px-4 font-normal tabular-nums" />}>
              <CalendarIcon aria-hidden className="size-4 text-muted-foreground" />
              {later ? fmt(later, { weekday: "short", day: "numeric", month: "short" }) : "Pick a date"}
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <Calendar
                mode="single"
                value={value || null}
                defaultMonth={(value ?? min).slice(0, 7)}
                unavailable={[{ before: min }, (iso: string) => !isOpenIso(iso)]}
                onValueChange={(next) => {
                  if (typeof next === "string") onPick(next);
                  setOpen(false);
                }}
                autoFocus
              />
            </PopoverContent>
          </Popover>
        ) : (
          // Our own text over a see-through native input: iOS draws an empty date field blank or white, and its picker opens on the chosen day only when the field holds one.
          <div className="relative">
            <span className="pointer-events-none flex h-11 items-center gap-2 rounded-full border border-border bg-card px-4 type-body text-ink tabular-nums">
              <CalendarIcon aria-hidden className="size-4 text-muted-foreground" />
              {later ? fmt(later, { weekday: "short", day: "numeric", month: "short" }) : "Pick a date"}
            </span>
            <input
              type="date"
              aria-label="Another date"
              min={min}
              value={value ?? min}
              onChange={(e) => e.target.value && onPick(e.target.value)}
              className="absolute inset-0 size-full cursor-pointer rounded-full opacity-0 [color-scheme:light] text-base"
            />
          </div>
        )}
      </div>
    </div>
  );
}
