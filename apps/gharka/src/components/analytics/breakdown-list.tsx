"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Tooltip, TooltipTrigger } from "@foundry/ui/tooltip";
import { ChartEmpty } from "./chart-boundary";
import { ChartTip } from "./chart-tip";

const PAGE_SIZE = 10;

export type BreakdownRow = {
  label: string;
  n: number;
  href?: string;
  meta?: string;
  /** Replaces the count; the bar still uses `n`. */
  aside?: string;
  active?: boolean;
  muted?: boolean;
  color?: string;
  tip?: ReactNode;
};

/** A list rather than a chart wherever each row links to its tickets. Bar widths stay relative to the full list. */
export function BreakdownList({
  rows,
  emptyLabel = "Nothing in this range.",
  total,
  footer,
  pageSize = PAGE_SIZE,
}: {
  rows: BreakdownRow[];
  emptyLabel?: string;
  /** Defaults to the largest row. */
  total?: number;
  footer?: ReactNode;
  pageSize?: number;
}) {
  const [page, setPage] = useState(0);
  const size = pageSize;
  const visible = rows.filter((r) => r.n > 0 || r.active);

  useEffect(() => {
    setPage(0);
  }, [visible.length, visible[0]?.label, visible[0]?.meta]);

  if (visible.length === 0) {
    return <ChartEmpty message={emptyLabel} />;
  }
  const denom = total ?? Math.max(...visible.map((r) => r.n), 1);
  const pageCount = Math.max(1, Math.ceil(visible.length / size));
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  const pageRows = visible.slice(safePage * size, (safePage + 1) * size);

  return (
    <div className="flex flex-col gap-1">
      <ul className="divide-border/60 -my-1 divide-y">
        {pageRows.map((r) => {
          const pct = denom > 0 ? Math.round((r.n / denom) * 100) : 0;
          const body = (
            <div className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className={cn("truncate text-sm", r.muted && "text-muted-foreground")}>{r.label}</span>
                  <span className="text-sm font-semibold tabular-nums">{r.aside ?? r.n}</span>
                </div>
                {r.meta ? <p className="text-muted-foreground truncate text-xs">{r.meta}</p> : null}
                <div className="bg-muted mt-1.5 h-1.5 w-full overflow-hidden rounded-full">
                  <div
                    className={cn("h-full rounded-full", r.muted ? "bg-muted-foreground/40" : "bg-chart-1")}
                    style={{ width: `${pct}%`, ...(r.color && !r.muted ? { background: r.color } : {}) }}
                  />
                </div>
              </div>
            </div>
          );
          return (
            <li key={`${r.label}-${r.meta ?? ""}`}>
              {r.tip ? (
                <Tooltip>
                  <TooltipTrigger render={
                    <div tabIndex={0} className="focus-visible:ring-ring/50 cursor-default rounded-sm outline-none focus-visible:ring-2">
                      {body}
                    </div>
                  } />
                  <ChartTip side="left" className="max-w-xs">
                    {r.tip}
                  </ChartTip>
                </Tooltip>
              ) : r.href ? (
                <a
                  href={r.href}
                  className={cn(
                    "hover:bg-muted/50 -mx-2 block rounded-md px-2 transition-colors",
                    r.active && "bg-muted/60",
                  )}
                >
                  {body}
                </a>
              ) : (
                body
              )}
            </li>
          );
        })}
        {footer ? <li className="pt-2">{footer}</li> : null}
      </ul>
      {visible.length > pageSize ? (
        <div className="flex items-center justify-end gap-2 pt-2 text-xs text-muted-foreground">
          <span className="mr-auto tabular-nums">{`Page ${safePage + 1} of ${pageCount}`}</span>
          <Button variant="outline" size="sm" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Previous</Button>
          <Button variant="outline" size="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>Next</Button>
        </div>
      ) : null}
    </div>
  );
}
