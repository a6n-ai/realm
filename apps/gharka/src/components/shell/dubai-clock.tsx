import { CalendarCheck2Icon, TimerIcon } from "lucide-react";
import { type ComponentType, useEffect, useState } from "react";
import { formatCountdown, hourLabel, isDeliveryToday, nextCutoff } from "../../lib/clock";
import { toIso } from "../../lib/plan-builder";
import { type BusinessRules, cutoffHourOn } from "../../lib/rules";

function Row({ icon: Icon, label, value, warn }: { icon: ComponentType<{ className?: string }>; label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 text-xs">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </span>
      <span className={`truncate tabular-nums ${warn ? "text-(--warn)" : "text-foreground"}`}>{value}</span>
    </div>
  );
}

// Dubai time for staff elsewhere. Empty until mounted: the server's clock is not the viewer's, so a first paint would mismatch.
export function DubaiClock({ rules }: { rules: BusinessRules }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);
  if (!now) return null;

  const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: rules.timeZone, ...opts }).format(now);
  const cutoff = nextCutoff(now, rules);
  const left = cutoff.at - now.getTime();
  const cutoffTime = hourLabel(cutoffHourOn(toIso(cutoff.forDay), rules));
  return (
    <div role="group" aria-label="Dubai time" className="grid min-w-0 gap-2 rounded-lg border bg-muted/30 p-3 group-data-[collapsible=icon]:hidden">
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span role="img" aria-label="Dubai" className="text-sm leading-none">
            🇦🇪
          </span>
          <span className="truncate">{fmt({ weekday: "short", day: "numeric", month: "short" })}</span>
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums">
          {fmt({ hour: "numeric", minute: "2-digit", hour12: true })} <span className="text-xs font-normal text-muted-foreground">GST</span>
        </span>
      </div>
      <Row icon={TimerIcon} label="Cutoff" value={`${cutoffTime} · in ${formatCountdown(left)}`} warn={left <= 3_600_000} />
      <Row icon={CalendarCheck2Icon} label="Today" value={isDeliveryToday(now, rules) ? "Delivery day" : "No deliveries"} />
    </div>
  );
}
