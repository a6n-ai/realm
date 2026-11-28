"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { PlanType } from "@/db/schema/enums";
import { setMode } from "@/lib/mode/actions";
import { cn, FOCUS } from "@/components/kit/cn";

const OPTIONS: { mode: PlanType; label: string }[] = [
  { mode: "tiffin", label: "Indian" },
  { mode: "healthy", label: "Health" },
];

/** Header switch between the customer's two kinds of plan; shown only when they have both. */
export function ModeSwitch({ mode }: { mode: PlanType }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const pick = (next: PlanType) => {
    if (next === mode) return;
    start(async () => {
      await setMode(next);
      router.refresh();
    });
  };
  return (
    <div role="radiogroup" aria-label="Plan type" className="flex items-center rounded-full border border-border p-0.5 text-xs font-semibold" aria-busy={pending}>
      {OPTIONS.map((o) => (
        <button
          key={o.mode}
          type="button"
          role="radio"
          aria-checked={o.mode === mode}
          disabled={pending}
          onClick={() => pick(o.mode)}
          className={cn(FOCUS, "rounded-full px-2.5 py-1 transition-colors", o.mode === mode ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
