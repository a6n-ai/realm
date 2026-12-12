import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { formatDay, fromIso } from "../../lib/plan-builder";
import type { MyDelivery } from "../../lib/subscribe/customer";

const monthOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(fromIso(iso));

function statusOf(d: MyDelivery) {
  if (d.status === "paused") return d.closed ? "Kitchen closed" : "Paused";
  if (d.status === "scheduled") return d.canPause ? (d.makeup ? "Added at the end" : "Scheduled") : "Scheduled, cut-off passed";
  return d.status.charAt(0).toUpperCase() + d.status.slice(1);
}

export function DeliveryDays({ days, busy, onChange }: { days: MyDelivery[]; busy: string | null; onChange: (date: string, action: "pause" | "resume") => void }) {
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))];
  return (
    <div className="flex flex-col gap-6">
      {months.map((m) => {
        const inMonth = days.filter((d) => d.date.startsWith(m));
        return (
          <section key={m} aria-labelledby={`dm-${m}`} className="flex flex-col gap-1">
            <h2 id={`dm-${m}`} className="type-h3 font-semibold">
              {monthOf(inMonth[0].date)}
            </h2>
            <ul className="divide-y divide-border">
              {inMonth.map((d) => {
                const action = d.canPause ? "pause" : d.canResume ? "resume" : null;
                return (
                  <li key={d.date} className="flex min-h-14 items-center justify-between gap-3 py-2">
                    <div className="flex min-w-0 flex-col">
                      <span className="type-body font-medium tabular-nums">{formatDay(fromIso(d.date))}</span>
                      <span className={cn("type-caption", d.status === "paused" ? "text-destructive" : "text-muted-foreground")}>{statusOf(d)}</span>
                    </div>
                    {action ? (
                      <Button type="button" variant="outline" className="min-h-11 rounded-full px-5" disabled={busy !== null} onClick={() => onChange(d.date, action)}>
                        {busy === d.date ? "Saving" : action === "pause" ? "Pause" : "Resume"}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
