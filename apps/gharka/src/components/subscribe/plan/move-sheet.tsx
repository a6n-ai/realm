import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle } from "@foundry/ui/sheet";
import { CalendarCheck, Truck } from "lucide-react";
import { useState } from "react";
import { formatDay, fromIso } from "../../../lib/plan-builder";
import { mondayOf } from "./dates";
import { DayStrip, FOCUS } from "./day-strip";
import { useSheetSide } from "../use-sheet";

/** Pick where a day goes: the end of the plan, or a free day on the week strip. */
export function MoveSheet({ date, today, targets, lastDate, busy, error, open, onClose, onMove }: {
  date: string;
  today: string;
  targets: string[];
  lastDate: string;
  busy: boolean;
  error: string | null;
  open: boolean;
  onClose: () => void;
  onMove: (to: string) => void;
}) {
  const side = useSheetSide();
  const free = new Set(targets);
  const [picked, setPicked] = useState<string | null>(null);
  const [week, setWeek] = useState(mondayOf(targets[0] ?? date));
  const end = targets.find((d) => d > lastDate);
  const day = (iso: string) => formatDay(fromIso(iso));

  return (
    <Sheet side={side} open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent>
        <SheetTitle className="px-5 pt-5 type-h4 font-semibold">Move {day(date)}</SheetTitle>
        <div className="flex max-h-[75dvh] flex-col gap-4 overflow-y-auto px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          {end ? (
            <button
              type="button"
              aria-pressed={picked === end}
              onClick={() => {
                setPicked(end);
                setWeek(mondayOf(end));
              }}
              className={cn(FOCUS, "flex items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left transition-colors aria-pressed:border-brand aria-pressed:bg-tint")}
            >
              <CalendarCheck aria-hidden className="size-5 shrink-0 text-brand" />
              <span className="flex min-w-0 flex-col">
                <span className="type-body-s font-semibold">Move to end of plan</span>
                <span className="type-caption text-muted-foreground">{day(end)}</span>
              </span>
            </button>
          ) : null}
          <DayStrip
            week={week}
            onWeek={setWeek}
            first={mondayOf(targets[0] ?? date)}
            last={mondayOf(targets.at(-1) ?? date)}
            today={today}
            selected={picked}
            onPick={setPicked}
            day={(iso) => (free.has(iso) ? { label: "free" } : { label: "not available", disabled: true })}
          />
          <p className="flex items-center gap-2 type-body-s text-muted-foreground">
            {picked ? (
              <>
                <Truck aria-hidden className="size-4 text-brand" />
                Arrives {day(picked)}
              </>
            ) : (
              "Pick a day. Greyed days already have a delivery or are closed."
            )}
          </p>
          {error ? (
            <p role="alert" className="type-body-s text-destructive">{error}</p>
          ) : null}
          <Button type="button" className="h-12 rounded-full" disabled={!picked || busy} onClick={() => onMove(picked!)}>
            {busy ? "Moving" : picked ? `Move to ${day(picked)}` : "Move"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
