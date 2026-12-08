"use client";

import type { ReactNode } from "react";
import { ListPagination } from "@/components/ds";
import { ReuiFacetFilters } from "@/components/filters/reui-facet-filters";
import type { FacetDef } from "@/components/ds";

export function monthKey(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).format(ms);
}

export function monthLabel(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "long" }).format(ms);
}

/** Lists arrive newest first, so months stay contiguous. */
export function groupByMonth<T>(items: T[], at: (item: T) => number, timeZone: string) {
  const groups: { key: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const key = monthKey(at(item), timeZone);
    const last = groups.at(-1);
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, label: monthLabel(at(item), timeZone), items: [item] });
  }
  return groups;
}

export function GroupHeader({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 pb-2">
      <h2 className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">{children}</h2>
      {note && <span className="text-footnote tabular-nums text-muted-foreground">{note}</span>}
    </div>
  );
}

export function FilterBar({ spec }: { spec: FacetDef[] }) {
  return (
    <div className="[&_[data-variant=outline]]:rounded-full [&_[data-variant=outline]]:border-transparent! [&_[data-variant=outline]]:bg-foreground/8! [&_[data-variant=outline]]:text-foreground [&_[data-variant=outline]]:shadow-none [&_[data-variant=outline]:hover]:bg-foreground/13!">
      <ReuiFacetFilters spec={spec} />
    </div>
  );
}

export function QuietPagination({ page, size, total }: { page: number; size: number; total: number }) {
  if (total <= 10) return null;
  return (
    <div className="px-1 text-footnote [&_*]:text-footnote [&_button]:rounded-full [&_[data-variant=outline]]:border-transparent! [&_[data-variant=outline]]:bg-foreground/8! [&_[data-variant=outline]]:shadow-none [&_button:disabled]:opacity-40">
      <ListPagination page={page} size={size} total={total} />
    </div>
  );
}
