import { AlertCircle, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn, FONT } from "./cn";

/** Explanations are visible text, never tooltips. */
export function Reason({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn(FONT, "flex items-start gap-2 text-footnote text-[var(--muted-foreground)]", className)}>
      <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function Notice({ id, tone = "info", children, className }: { id?: string; tone?: "info" | "error"; children: ReactNode; className?: string }) {
  const error = tone === "error";
  return (
    <div
      id={id}
      role={error ? "alert" : "status"}
      className={cn(
        FONT,
        "flex items-start gap-2 rounded-2xl px-4 py-3 text-sm",
        error
          ? "bg-[color-mix(in_oklch,var(--s-hold,#f43f5e)_14%,transparent)] text-[#be123c] dark:text-[#fda4af]"
          : "bg-muted text-foreground",
        className,
      )}
    >
      {error ? <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /> : <Info aria-hidden className="mt-0.5 size-4 shrink-0" />}
      <div>{children}</div>
    </div>
  );
}
