import { cn } from "@foundry/ui/cn";
import type { SupportHoursView } from "../../../lib/tickets/hours";
import { CARD } from "../../home/parts";

export function SupportHours({ hours, compact = false }: { hours: SupportHoursView | null; compact?: boolean }) {
  if (!hours) return null;
  return (
    <section aria-label="Support hours" className={cn(CARD, "flex flex-col gap-2.5 px-4 py-3.5 sm:px-5")}>
      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 type-caption font-semibold",
            hours.open ? "bg-tint text-brand" : "bg-muted text-muted-foreground",
          )}
        >
          <span aria-hidden className={cn("size-1.5 rounded-full", hours.open ? "bg-brand" : "bg-muted-foreground")} />
          {hours.open ? "Open" : "Closed"}
        </span>
        <p className="min-w-0 type-body-s font-semibold">{hours.status}</p>
      </div>
      {hours.reply ? <p className="type-caption text-muted-foreground">{hours.reply}</p> : null}
      {!compact && hours.groups.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-2.5 type-caption text-muted-foreground">
          {hours.groups.map((g) => (
            <li key={g.days}>
              <span className="font-semibold text-foreground">{g.days}</span> {g.hours}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
