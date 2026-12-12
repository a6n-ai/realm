import { cn } from "@foundry/ui/cn";
import { Minus, Plus } from "lucide-react";
import type { ReactNode } from "react";

/** A count you nudge up or down: the number, what it counts, and two round buttons. The label is read out as the value changes. */
export function Counter({ value, unit, name, onLess, onMore, children }: { value: ReactNode; unit: string; name: string; onLess?: () => void; onMore?: () => void; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label={name} className="flex items-center justify-between gap-3">
        <Nudge label={`Fewer ${name.toLowerCase()}`} onClick={onLess}>
          <Minus aria-hidden className="size-5" />
        </Nudge>
        <p aria-live="polite" className="flex flex-col items-center">
          <span key={String(value)} data-garnish className="type-price font-bold tabular-nums">
            {value}
          </span>
          <span className="type-label text-muted-foreground">{unit}</span>
        </p>
        <Nudge label={`More ${name.toLowerCase()}`} onClick={onMore}>
          <Plus aria-hidden className="size-5" />
        </Nudge>
      </div>
      {children}
    </div>
  );
}

function Nudge({ label, onClick, children }: { label: string; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={!onClick}
      onClick={onClick}
      className={cn(
        "grid size-14 shrink-0 place-items-center rounded-full border border-ink bg-card transition-[scale,opacity] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        "enabled:active:scale-90 disabled:border-border disabled:opacity-40",
      )}
    >
      {children}
    </button>
  );
}
