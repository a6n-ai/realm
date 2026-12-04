import type { ReactNode } from "react";
import { AnalyticsStatCards, StatFootnote } from "@/components/dashboard/stat-cards";
import type { StatWire } from "@/lib/analytics/pages/stat-wire";

const fact = ({ label, value }: { label: string; value: string }) => (
  <StatFootnote key={label}>
    <span className="text-muted-foreground">{label}</span>
    <span className="text-foreground font-semibold tabular-nums">{value}</span>
  </StatFootnote>
);

function footer({ footnote, lines, note }: StatWire): ReactNode {
  if (footnote) return fact(footnote);
  if (lines) return <div className="flex flex-col gap-1">{lines.map(fact)}</div>;
  return note ? <p className="text-muted-foreground text-xs">{note}</p> : undefined;
}

export function StatWireCards({ items }: { items: StatWire[] }) {
  return <AnalyticsStatCards items={items.map((item) => ({ ...item, footer: footer(item) }))} />;
}
