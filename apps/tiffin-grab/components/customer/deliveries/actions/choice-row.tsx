"use client";
import { ChevronDown, Heart, Info } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Choice, ChoiceGroup, Pill } from "@/components/kit";

/** Names of the dishes customers pick most on the sheet's day; the sheet provides it once for every row. */
export const PopularDishes = createContext<ReadonlySet<string>>(new Set());

const muted = "text-[var(--muted-foreground)]";

/** One button in a row: a dish, a swap, or what the row was before a swap. */
export type RowChoice = {
  value: string;
  label: string;
  /** Greyed out: shown, but not a choice the customer can make right now. */
  disabled?: boolean;
  /** Why it's greyed out — behind a red ⓘ, so every button stays the same size. */
  reason?: string;
  /** Another category's item (rice instead of roti): listed after the dishes, as just another choice. */
  swap?: boolean;
};

/**
 * One composition row of Edit meal — a label and its grid of equal choice buttons.
 * Every category and every row state (plain, fixed, swapped, the dish picker a swap
 * brings) renders through this, so they all look and behave the same.
 */
export function ChoiceRow({
  label,
  hint,
  choices,
  value,
  onChange,
  nested = false,
  caption,
  children,
}: {
  label: string;
  /**
   * Inside an open category the header already names it: show just this ("12oz"), or nothing (null)
   * for a one-row category. `label` stays the group's accessible name. Undefined = label + hint.
   */
  caption?: string | null;
  /** Right of the label: "Included". */
  hint?: string;
  choices: RowChoice[];
  value: string;
  onChange: (value: string) => void;
  /** Indented under the row it belongs to (the dish picker inside a swapped row). */
  nested?: boolean;
  /** Under the buttons: nested pickers. */
  children?: ReactNode;
}) {
  const [why, setWhy] = useState<string | null>(null);
  const popular = useContext(PopularDishes);
  const shown = choices.find((c) => c.value === why && c.reason);
  return (
    <div className={nested ? "ml-3 grid gap-2 border-l-2 border-[var(--border,#E8E0D5)] pl-3" : "grid gap-2"}>
      {caption === undefined ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className={nested ? `text-footnote font-semibold ${muted}` : "text-subhead font-semibold"}>{label}</p>
          {hint && <p className={`text-footnote ${muted}`}>{hint}</p>}
        </div>
      ) : caption ? (
        <p className={`text-footnote font-semibold ${muted}`}>{caption}</p>
      ) : null}
      <ChoiceGroup label={label} value={value} onChange={onChange} className="grid grid-cols-2 gap-2">
        {[...choices.filter((c) => !c.swap), ...choices.filter((c) => c.swap)].map((c) => (
          <div key={c.value} className="relative" data-swap={c.swap ? "true" : undefined}>
            <Choice value={c.value} disabled={c.disabled} className="h-full min-h-12 w-full px-3.5 py-3 text-subhead font-semibold">
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left leading-snug">
                {c.label}
                {!c.swap && popular.has(c.label) && (
                  <Pill tone="brand" size="sm" icon={<Heart aria-hidden className="size-3 fill-current" />}>Popular</Pill>
                )}
              </span>
            </Choice>
            {c.reason && (
              // Outside the (disabled, faded) button so it stays red and tappable; it sits over the
              // empty radio circle, which means nothing on a choice that can't be picked.
              <button
                type="button"
                aria-label={`Why ${c.label} is unavailable`}
                aria-expanded={why === c.value}
                onClick={() => setWhy((w) => (w === c.value ? null : c.value))}
                className="text-destructive absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-[var(--card,#fff)]"
              >
                <Info aria-hidden className="size-4" />
              </button>
            )}
          </div>
        ))}
      </ChoiceGroup>
      {shown && (
        <p role="status" className="text-destructive text-footnote font-medium text-pretty">
          {shown.label}: {shown.reason}
        </p>
      )}
      {children}
    </div>
  );
}

/**
 * A category's heading with its rows under it. With `onToggle` it is an accordion row: closed it
 * shows the current dishes and a status, open it shows the rows. The sheet keeps one open at a time.
 */
export function CategorySection({ label, children, summary, status, open, onToggle }: {
  label: string;
  children: ReactNode;
  /** Closed: what the category holds now ("Chicken Curry · 12oz, Dal Tadka · 8oz"). */
  summary?: string;
  /** Default / Changed / Swapped / Locked. */
  status?: string;
  open?: boolean;
  onToggle?: () => void;
}) {
  if (!onToggle) {
    return (
      <section aria-label={label} className="grid gap-4">
        <h4 className={`text-footnote font-semibold uppercase tracking-wide ${muted}`}>{label}</h4>
        <div className="grid gap-5">{children}</div>
      </section>
    );
  }
  return (
    // A row of one grouped list (the sheet wraps the rows in a single bordered card with dividers).
    <section aria-label={label}>
      <button type="button" aria-expanded={!!open} onClick={onToggle} className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left [touch-action:manipulation]">
        <span className="min-w-0 flex-1">
          <span className={`block text-caption-2 font-semibold uppercase tracking-wide ${muted}`}>{label}</span>
          {summary && <span className="block truncate text-sm font-semibold">{summary}</span>}
        </span>
        {status && <span className={`shrink-0 text-caption ${muted}`}>{status}</span>}
        <ChevronDown aria-hidden className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""} ${muted}`} />
      </button>
      {open && <div className="grid gap-4 px-4 pb-4 pt-1">{children}</div>}
    </section>
  );
}
