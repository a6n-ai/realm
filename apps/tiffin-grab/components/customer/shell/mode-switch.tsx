"use client";

import { Leaf, Utensils } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PlanType } from "@/db/schema/enums";
import { setMode } from "@/lib/mode/actions";
import { Button } from "@/components/kit/button";
import { cn, FOCUS } from "@/components/kit/cn";
import { Sheet } from "@/components/kit/sheet";
import { cancelWash, endWash, startWash } from "./mode-wash";

const OPTIONS: { mode: PlanType; label: string }[] = [
  { mode: "tiffin", label: "Indian" },
  { mode: "healthy", label: "Health" },
];

const SLIDE = "transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";
const SPIN = "transition-[opacity,transform,rotate] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

/**
 * The "Health" toggle between the customer's two kinds of plan; shown only when they have both. With
 * `hrefFor` it navigates there, for pages whose URL carries the mode. With `ask` it confirms first.
 */
export function ModeSwitch({ mode, options = OPTIONS, onPick, hrefFor, ask = false }: { mode: PlanType; options?: { mode: PlanType; label: string }[]; onPick?: (mode: PlanType) => void; hrefFor?: (mode: PlanType) => string; ask?: boolean }) {
  const router = useRouter();
  const [shown, setShown] = useState(mode);
  const [seen, setSeen] = useState(mode);
  if (seen !== mode) {
    setSeen(mode);
    setShown(mode);
  }
  const [question, setQuestion] = useState<{ to: PlanType; open: boolean }>({ to: mode, open: false });
  const button = useRef<HTMLButtonElement>(null);
  // Where the tap was: the open dialog pins the page, which can move the toggle off screen.
  const origin = useRef<DOMRect | null>(null);
  const turn = useRef(0);
  useEffect(() => endWash(mode), [mode]);

  const label = (m: PlanType) => options.find((o) => o.mode === m)?.label;
  const on = shown === "healthy";

  const go = async (next: PlanType) => {
    const mine = ++turn.current;
    setShown(next);
    onPick?.(next);
    // Tapping back to the page's own mode has nothing to cover, and no mode change would end a wash.
    if (next === mode) cancelWash();
    else startWash(next, { getBoundingClientRect: () => origin.current! });
    try {
      await setMode(next);
    } catch {
      if (mine === turn.current) {
        setShown(mode);
        cancelWash();
      }
      return;
    }
    if (mine !== turn.current) return;
    if (hrefFor) router.replace(hrefFor(next));
    else router.refresh();
  };

  const tap = () => {
    const next = on ? (options.find((o) => o.mode !== "healthy")?.mode ?? "tiffin") : "healthy";
    origin.current = button.current!.getBoundingClientRect();
    if (ask) setQuestion({ to: next, open: true });
    else void go(next);
  };
  const close = () => setQuestion((q) => ({ ...q, open: false }));

  return (
    <>
      <button ref={button} type="button" role="switch" aria-checked={on} onClick={tap} className={cn(FOCUS, "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full text-xs font-semibold [touch-action:manipulation]")}>
        <span aria-hidden className={cn("flex h-6 w-10 items-center rounded-full p-0.5 transition-colors motion-reduce:transition-none", on ? "bg-primary" : "bg-border")}>
          <span className={cn("relative size-5 rounded-full bg-white text-(--knob-ink,var(--primary))", SLIDE, on && "translate-x-4")}>
            <Utensils className={cn("absolute inset-1 size-3", SPIN, on && "-rotate-90 opacity-0")} />
            <Leaf className={cn("absolute inset-1 size-3", SPIN, !on && "rotate-90 opacity-0")} />
          </span>
        </span>
        {label("healthy")}
      </button>
      <span aria-live="polite" className="sr-only">{`${label(mode)} plans`}</span>
      <Sheet
        bottom
        open={question.open}
        onClose={close}
        title={`Switch to ${label(question.to)} plans?`}
        footer={
          <div className="flex flex-col gap-2">
            <Button variant="primary" size="lg" onClick={() => { close(); void go(question.to); }}>Switch</Button>
            <Button variant="quiet" size="lg" onClick={close}>Keep this plan</Button>
          </div>
        }
      >
        <p className="pb-4 text-subhead text-muted-foreground">Your choices so far will be cleared.</p>
      </Sheet>
    </>
  );
}
