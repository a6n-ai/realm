import { cn } from "@foundry/ui/cn";

export type Stop = { id: string; big: string; small?: string };

/** Every choice at once as stops on one line; the line fills up to the chosen stop. */
export function Stops({ label, value, items, onChange }: { label: string; value: string | undefined; items: Stop[]; onChange: (id: string) => void }) {
  const at = Math.max(0, items.findIndex((i) => i.id === value));
  const n = items.length;
  return (
    <div role="radiogroup" aria-label={label} className="relative grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      <span aria-hidden className="absolute top-3 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-ink/15" style={{ left: `${50 / n}%`, right: `${50 / n}%` }}>
        <span className="block h-full origin-left rounded-full bg-brand transition-transform duration-500 ease-(--ease-soft) motion-reduce:transition-none" style={{ transform: `scaleX(${n > 1 ? at / (n - 1) : 1})` }} />
      </span>
      {items.map((i, k) => {
        const on = k === at;
        return (
          <button
            key={i.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${i.big}${i.small ? `, ${i.small}` : ""}`}
            onClick={() => onChange(i.id)}
            className="group relative flex min-h-16 flex-col items-center gap-1.5 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span
              aria-hidden
              className={cn(
                "z-10 size-6 rounded-full border-2 transition-[background-color,border-color,scale] duration-300 ease-(--ease-soft) motion-reduce:transition-none",
                on ? "scale-110 border-ink bg-ink ring-4 ring-ink/15" : k < at ? "border-brand bg-brand" : "border-ink/30 bg-card group-hover:border-ink",
              )}
            />
            <span className={cn("flex flex-col items-center leading-tight transition-[scale] duration-300 ease-(--ease-soft) motion-reduce:transition-none", on && "scale-110")}>
              <span className={cn("type-h3 tabular-nums", on ? "font-bold" : "font-medium text-muted-foreground")}>{i.big}</span>
              {i.small ? <span className={cn("type-caption whitespace-nowrap", on ? "font-semibold text-foreground" : "text-muted-foreground")}>{i.small}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
