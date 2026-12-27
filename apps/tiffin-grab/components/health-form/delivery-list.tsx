"use client";

import { formatDateOnly } from "@/lib/format/datetime";
import { unitCount } from "@/lib/orders/ordering";

const SHOWN = 4;

export function DeliveryList({ planned, unit = "meal" }: { unit?: string; planned: { date: string; units: number }[] }) {
  if (!planned.length) return <p className="text-footnote text-muted-foreground">Pick a delivery option and a first delivery to see your deliveries.</p>;
  return (
    <ul aria-label="Your deliveries" className="flex flex-col gap-1 text-sm">
      {planned.slice(0, SHOWN).map((d) => (
        <li key={d.date} className="tabular-nums">{formatDateOnly(d.date, { mode: "weekdayMd" })} · {unitCount(d.units, unit)}</li>
      ))}
      {planned.length > SHOWN ? <li className="text-muted-foreground">and {planned.length - SHOWN} more</li> : null}
    </ul>
  );
}
