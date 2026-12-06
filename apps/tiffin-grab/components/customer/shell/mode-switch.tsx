"use client";

import { useRouter } from "next/navigation";
import { type KeyboardEvent, useRef, useTransition } from "react";
import type { PlanType } from "@/db/schema/enums";
import { setMode } from "@/lib/mode/actions";
import { cn, FOCUS } from "@/components/kit/cn";

const OPTIONS: { mode: PlanType; label: string }[] = [
  { mode: "tiffin", label: "Indian" },
  { mode: "healthy", label: "Health" },
];

/** Header switch between the customer's two kinds of plan; shown only when they have both. With `hrefFor` it navigates there, for pages whose URL carries the mode. */
export function ModeSwitch({ mode, options = OPTIONS, onPick, hrefFor }: { mode: PlanType; options?: { mode: PlanType; label: string }[]; onPick?: (mode: PlanType) => void; hrefFor?: (mode: PlanType) => string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const pick = (next: PlanType) => {
    if (next === mode) return;
    onPick?.(next);
    start(async () => {
      await setMode(next);
      if (hrefFor) router.replace(hrefFor(next));
      else router.refresh();
    });
  };
  const onKey = (e: KeyboardEvent, at: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = (at + step + options.length) % options.length;
    buttons.current[to]?.focus();
    pick(options[to]!.mode);
  };
  return (
    <div role="radiogroup" aria-label="Plan type" className="flex items-center rounded-full border border-border p-0.5 text-xs font-semibold" aria-busy={pending}>
      {options.map((o, i) => (
        <button
          key={o.mode}
          ref={(el) => { buttons.current[i] = el; }}
          type="button"
          role="radio"
          aria-checked={o.mode === mode}
          tabIndex={o.mode === mode ? 0 : -1}
          disabled={pending}
          onClick={() => pick(o.mode)}
          onKeyDown={(e) => onKey(e, i)}
          className={cn(FOCUS, "rounded-full px-2.5 py-1 transition-colors motion-reduce:transition-none", o.mode === mode ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
      <span aria-live="polite" className="sr-only">{`${options.find((o) => o.mode === mode)?.label} plans`}</span>
    </div>
  );
}
