import { AnalyticsStatCards, StatFootnote } from "@/components/dashboard/stat-cards";
import type { StatWire } from "@/lib/analytics/pages/stat-wire";

export function StatWireCards({ items }: { items: StatWire[] }) {
  return (
    <AnalyticsStatCards
      items={items.map(({ footnote, note, ...item }) => ({
        ...item,
        footer: footnote ? (
          <StatFootnote>
            <span className="text-muted-foreground">{footnote.label}</span>
            <span className="text-foreground font-semibold tabular-nums">{footnote.value}</span>
          </StatFootnote>
        ) : note ? (
          <p className="text-muted-foreground text-xs">{note}</p>
        ) : undefined,
      }))}
    />
  );
}
