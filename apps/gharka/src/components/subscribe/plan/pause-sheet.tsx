import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle } from "@foundry/ui/sheet";
import { useRouter } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { formatDay, fromIso } from "../../../lib/plan-builder";
import type { MyDeliveries } from "../../../lib/subscribe/customer";
import { changeMyDaysFn } from "../../../lib/subscribe/me.fns";
import { DAYS_PER_CALL } from "../../../lib/subscribe/schemas";
import { monthCells, part, shiftMonth } from "./dates";
import { FOCUS } from "./day-strip";
import { useSheetSide } from "../use-sheet";

/** How many pause days and separate pauses the plan has used. Kitchen closures are not the customer's pauses. */
function budget(detail: MyDeliveries) {
  let used = 0;
  let runs = 0;
  let open = false;
  for (const d of detail.deliveries.filter((x) => !x.closed)) {
    const paused = d.status === "paused";
    if (paused) used++;
    if (paused && !open) runs++;
    open = paused;
  }
  const { maxPauses, maxPauseDays, maxPauseStretch } = detail.limits;
  return [
    maxPauseDays === null ? null : `${used} of ${maxPauseDays} pause days used`,
    maxPauses === null ? null : `${Math.max(maxPauses - runs, 0)} pauses left`,
    maxPauseStretch === null ? null : `Up to ${maxPauseStretch} days at a time`,
  ].filter((line): line is string => line !== null);
}

/** Pause or resume many days at once: a holiday away is one visit here. */
export function PauseSheet({ detail, open, onClose }: { detail: MyDeliveries; open: boolean; onClose: () => void }) {
  const side = useSheetSide();
  const router = useRouter();
  const pausable = detail.deliveries.filter((d) => d.canPause).map((d) => d.date);
  const resumable = detail.deliveries.filter((d) => d.canResume).map((d) => d.date);
  const can = new Set([...pausable, ...resumable]);
  const byDate = new Map(detail.deliveries.map((d) => [d.date, d]));
  const months = [...new Set([...can].map((d) => d.slice(0, 7)))].sort();
  const [month, setMonth] = useState(months[0] ?? detail.today.slice(0, 7));
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const toPause = picked.filter((d) => byDate.get(d)?.canPause);
  const toResume = picked.filter((d) => byDate.get(d)?.canResume);
  const label = toPause.length && toResume.length ? `Pause ${toPause.length}, resume ${toResume.length}` : toResume.length ? `Resume ${toResume.length === 1 ? "this delivery" : `${toResume.length} deliveries`}` : toPause.length > 1 ? `Pause ${toPause.length} deliveries` : "Pause this delivery";

  async function commit(pause: string[], resume: string[]) {
    setBusy(true);
    setMessage(null);
    try {
      // Long plans go up in batches: resumes first, latest day first, as the server orders them.
      const batches = (list: string[]) => Array.from({ length: Math.ceil(list.length / DAYS_PER_CALL) }, (_, i) => list.slice(i * DAYS_PER_CALL, (i + 1) * DAYS_PER_CALL));
      const calls = [...batches([...resume].sort().reverse()).map((list) => ({ pause: [], resume: list })), ...batches([...pause].sort()).map((list) => ({ pause: list, resume: [] }))];
      let changed = 0;
      let code: string | undefined;
      for (const call of calls) {
        const res = await changeMyDaysFn({ data: { orderId: detail.id, ...call } });
        changed += "done" in res ? (res.done ?? 0) : 0;
        if (!res.ok) {
          code = res.code;
          break;
        }
      }
      await router.invalidate();
      setPicked([]);
      if (!code) return onClose();
      const done = changed ? `${changed} ${changed === 1 ? "day" : "days"} changed. ` : "";
      setMessage(done + (code === "pause_limit" ? "The rest would go past the pause limit for your plan." : code === "too_late" ? "The rest are past their cut-off." : "The rest could not be changed."));
    } catch {
      setMessage("Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet side={side} open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent>
        <SheetTitle className="px-5 pt-5 type-h4 font-semibold">Pause deliveries</SheetTitle>
        <div className="flex max-h-[75dvh] flex-col gap-4 overflow-y-auto px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <p className="type-body-s text-muted-foreground">Tap days to pause or resume, before their cut-off. A paused day moves to the end of your plan.</p>
          {budget(detail).map((line) => (
            <p key={line} className="type-caption font-semibold text-muted-foreground">{line}</p>
          ))}
          {months.length ? (
            <>
              <div className="flex items-center justify-between">
                <Button type="button" variant="ghost" className="size-11 rounded-full p-0" aria-label="Previous month" disabled={month <= months[0]!} onClick={() => setMonth(shiftMonth(month, -1))}>
                  <ChevronLeft aria-hidden className="size-5" />
                </Button>
                <h3 className="type-body font-semibold" aria-live="polite">{part(`${month}-01`, { month: "long", year: "numeric" })}</h3>
                <Button type="button" variant="ghost" className="size-11 rounded-full p-0" aria-label="Next month" disabled={month >= months.at(-1)!} onClick={() => setMonth(shiftMonth(month, 1))}>
                  <ChevronRight aria-hidden className="size-5" />
                </Button>
              </div>
              <div className="grid grid-cols-7 justify-items-center gap-y-1.5">
                {["M", "T", "W", "T", "F", "S", "S"].map((w, i) => (
                  <span key={i} aria-hidden className="type-caption font-semibold text-muted-foreground">{w}</span>
                ))}
                {monthCells(month).map((date) => {
                  if (!date.startsWith(month)) return <span key={date} aria-hidden />;
                  if (!can.has(date)) return <span key={date} aria-hidden className="grid size-11 place-items-center type-body-s text-muted-foreground opacity-40">{Number(date.slice(8))}</span>;
                  const paused = byDate.get(date)!.status === "paused";
                  const on = picked.includes(date);
                  return (
                    <button
                      key={date}
                      type="button"
                      aria-pressed={on}
                      aria-label={`${formatDay(fromIso(date))}${paused ? ", paused" : ""}`}
                      onClick={() => setPicked((now) => (on ? now.filter((d) => d !== date) : [...now, date]))}
                      className={cn(FOCUS, "grid size-11 place-items-center rounded-full border border-border bg-card type-body-s font-semibold tabular-nums transition-transform active:scale-90 motion-reduce:transition-none", paused && "border-dashed border-terracotta bg-terracotta-tint", on && "!border-brand !bg-brand text-brand-foreground")}
                    >
                      {Number(date.slice(8))}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="type-body-s text-muted-foreground">No upcoming deliveries can be paused.</p>
          )}
          {message ? (
            <p role="alert" className="type-body-s text-destructive">{message}</p>
          ) : null}
          <div className="flex justify-end gap-2">
            {pausable.length > 1 ? (
              <Button type="button" variant="outline" className="h-11 rounded-full" disabled={busy} onClick={() => commit(pausable, [])}>Pause all</Button>
            ) : null}
            {resumable.length > 1 ? (
              <Button type="button" variant="outline" className="h-11 rounded-full" disabled={busy} onClick={() => commit([], resumable)}>Resume all</Button>
            ) : null}
          </div>
          <Button type="button" className="h-12 rounded-full" disabled={busy || picked.length === 0} onClick={() => commit(toPause, toResume)}>
            {busy ? "Saving" : picked.length ? label : "Tap a day to pause or resume"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
