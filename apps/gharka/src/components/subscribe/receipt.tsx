import { cn } from "@foundry/ui/cn";
import { useState } from "react";
import type { PriceLine } from "./summary";

const TORN = `polygon(0 0,100% 0,${Array.from({ length: 21 }, (_, i) => `${100 - i * 5}% ${i % 2 ? "100%" : "calc(100% - 8px)"}`).join(",")})`;
const stamp = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dubai" });

export type ReceiptView = { title: string; subtitle: string; lines: PriceLine[]; total: { label: string; value: string }; details: [label: string, value: string][] };

/** The order as a paper slip that feeds out of a printer line by line. Someone who asked for less motion sees it whole. */
export function Receipt({ title, subtitle, lines, total, details }: ReceiptView) {
  const [at] = useState(() => stamp.format(new Date()));
  const rows = lines.length + details.length + 5;
  return (
    <div className="w-full max-w-xs">
      <p className="rounded-full border border-border bg-muted px-4 py-2.5 text-center type-caption text-muted-foreground">Receipt</p>
      <div className="-mt-1 overflow-hidden px-3">
        <div className="flex flex-col gap-3 bg-background px-5 pt-5 pb-7 text-left type-body-s tabular-nums transition-transform starting:-translate-y-full motion-reduce:transition-none" style={{ clipPath: TORN, transitionDuration: `${rows * 130}ms`, transitionTimingFunction: `steps(${rows})` }}>
          <p className="flex flex-col">
            <span className="type-title font-semibold">{title}</span>
            <span className="type-caption text-muted-foreground">{subtitle}</span>
          </p>
          {lines.length ? (
            <dl className="flex flex-col gap-1.5 border-t border-dashed border-border pt-3">
              {lines.map((l) => (
                <Row key={l.label} label={l.label} value={l.value} />
              ))}
            </dl>
          ) : null}
          <dl className="border-y border-dashed border-border py-3">
            <Row label={total.label} value={total.value} className="font-semibold" />
          </dl>
          <dl className="flex flex-col gap-1 type-caption text-muted-foreground">
            {[...details, ["Date", at] as const].map(([label, value]) => (
              <Row key={label} label={label} value={value} />
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("flex justify-between gap-3", className)}>
      <dt className="shrink-0">{label}</dt>
      <dd className="min-w-0 text-right break-words">{value}</dd>
    </div>
  );
}
