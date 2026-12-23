import { ConsoleLink } from "@foundry/ui/admin/router";

export type Stat = { label: string; value: number | string; hint: string; to?: string };

// Headline figures in one divided card, as on TiffinGrab's Overview. The cells wrap and stretch, so no row has a hole.
export function StatCards({ items }: { items: Stat[] }) {
  if (!items.length) return null;
  const cell = "grid flex-1 basis-48 content-start gap-1 bg-card p-4";
  return (
    <div className="flex flex-wrap gap-px overflow-hidden rounded-xl border bg-border">
      {items.map(({ label, value, hint, to }) => {
        const body = (
          <>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="font-mono text-2xl tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </>
        );
        return to ? (
          <ConsoleLink key={label} to={to} className={`${cell} outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}>
            {body}
          </ConsoleLink>
        ) : (
          <div key={label} className={cell}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
