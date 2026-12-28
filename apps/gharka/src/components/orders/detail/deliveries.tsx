import { Button } from "@foundry/ui/admin/button";
import { cn } from "@foundry/ui/cn";
import { useState } from "react";
import { monthCells, part, shiftMonth } from "../../subscribe/plan/dates";
import { shortDate } from "../format";
import { dayLabel } from "./day-label";
import { DayPanel } from "./day-panel";
import { Card, type OrderData } from "./parts";
import { PauseDays } from "./pause-days";

const DAY_STATE = {
  scheduled: "border-border bg-background hover:bg-muted",
  paused: "border-dashed border-border bg-muted/40 text-muted-foreground",
  cancelled: "border-border bg-muted/40 text-muted-foreground line-through",
} as const;

export function Deliveries({ data }: { data: OrderData }) {
  const o = data.order;
  const byDate = new Map(o.deliveries.map((d) => [d.date, d]));
  const first = (byDate.has(data.today) ? data.today : (o.nextDate ?? o.deliveries[0]?.date)) ?? data.today;
  const [selected, setSelected] = useState(first);
  const [month, setMonth] = useState(first.slice(0, 7));
  const day = byDate.get(selected);
  const [list, setList] = useState(false);
  const last = o.deliveries.filter((d) => d.status === "scheduled").at(-1)?.date;
  const pick = (iso: string) => {
    setSelected(iso);
    setMonth(iso.slice(0, 7));
  };
  const waiting = o.status === "pending";
  const cardUnpaid = data.pay?.money?.payments.some((p) => p.method === "stripe" && (p.status === "pending" || p.status === "expired")) && data.pay.money.outstandingAed > 0;

  if (waiting)
    return (
      <Card title={`Deliveries · ${o.days} days, ${o.awaitsPayment ? "not paid" : "not approved"}`}>
        <p className="text-sm text-muted-foreground">
          {o.awaitsPayment ? "Starts by itself once it is paid in full. Take the payment on the Payments tab." : cardUnpaid ? "The customer started a card payment and has not finished it. Approve only if they will pay another way." : "Approving books the delivery days. Record cash on the Payments tab when you get it."}
        </p>
      </Card>
    );

  return (
    <div className="grid content-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card title={`Deliveries · ${o.remaining} of ${o.days} to go`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
              ‹
            </Button>
            <span className="min-w-32 text-center text-sm font-medium" aria-live="polite">
              {part(`${month}-01`, { month: "long", year: "numeric" })}
            </span>
            <Button size="sm" variant="ghost" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
              ›
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {last ? (
              <Button size="sm" variant="ghost" onClick={() => pick(last)}>
                Last delivery
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" aria-pressed={list} onClick={() => setList(!list)}>
              {list ? "Show calendar" : "Show list"}
            </Button>
            <PauseDays data={data} />
          </div>
        </div>
        {list ? (
          <ul className="grid max-h-96 divide-y overflow-y-auto">
            {o.deliveries.map((d) => (
              <li key={d.id}>
                <button type="button" aria-pressed={d.date === selected} onClick={() => pick(d.date)} className={cn("flex w-full justify-between gap-2 px-2 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", d.date === selected && "bg-muted")}>
                  <span>{shortDate(d.date)}</span>
                  <span className="text-muted-foreground">{dayLabel(d, data.today, data.now)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground" aria-hidden>
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {monthCells(month).map((iso) => {
            const d = byDate.get(iso);
            const date = Number(iso.slice(8));
            const outside = !iso.startsWith(month);
            if (!d)
              return (
                <span key={iso} className={cn("min-h-14 rounded-lg p-1.5 font-mono text-xs tabular-nums text-muted-foreground", outside && "opacity-40")}>
                  {date}
                </span>
              );
            const label = dayLabel(d, data.today, data.now);
            return (
              <button
                key={iso}
                type="button"
                aria-pressed={iso === selected}
                aria-label={`${shortDate(iso)}, ${label}`}
                onClick={() => setSelected(iso)}
                className={cn(
                  "grid min-h-14 content-between gap-1 rounded-lg border p-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  DAY_STATE[d.status as keyof typeof DAY_STATE],
                  iso === selected && "border-foreground ring-1 ring-foreground",
                  outside && "opacity-60",
                )}
              >
                <span className="font-mono text-xs tabular-nums">{date}</span>
                <span className="hidden truncate text-xs sm:block">{label}</span>
              </button>
            );
          })}
        </div>
          </>
        )}
      </Card>
      {day ? (
        <DayPanel key={day.date} data={data} day={day} />
      ) : (
        <Card title="No delivery">
          <p className="text-sm text-muted-foreground">Pick a delivery day in the calendar.</p>
        </Card>
      )}
    </div>
  );
}
