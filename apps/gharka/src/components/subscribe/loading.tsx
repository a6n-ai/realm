import { cn } from "@foundry/ui/cn";
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { Me } from "../../lib/subscribe/me.fns";

// The bars of the page the customer just left: a loading page keeps them, so only the data blocks change.
let last: { me: Me; publicUrl: string } | null = null;
export const shellMemory = () => last;
/** A signed-out browser keeps nothing of the last customer: the next one to load a page must not see their name or coins. */
export const forgetShell = () => {
  last = null;
};
export const rememberShell = (me: Me, publicUrl: string) => {
  last = { me, publicUrl };
};

/** A thin green bar along the top while a page loads. It waits a moment, so a fast page never flashes it. */
export function TopProgress() {
  const loading = useRouterState({ select: (s) => s.isLoading });
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!loading) return setShown(false);
    const id = setTimeout(() => setShown(true), 200);
    return () => clearTimeout(id);
  }, [loading]);
  if (!shown) return null;
  return (
    <div role="progressbar" aria-label="Loading" className="pointer-events-none fixed inset-x-0 top-0 z-60 h-0.5 overflow-hidden">
      <span className="absolute inset-0 bg-brand motion-safe:animate-[top-progress_1.2s_ease-in-out_infinite] motion-reduce:opacity-60" />
    </div>
  );
}

/** A grey block the size of the thing it stands for. */
export function Block({ className }: { className?: string }) {
  return <div aria-hidden className={cn("rounded-2xl bg-muted motion-safe:animate-pulse", className)} />;
}

