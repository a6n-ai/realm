import { cn } from "@foundry/ui/cn";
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

/** A grey block the size of the thing it stands for. */
export function Block({ className }: { className?: string }) {
  return <div aria-hidden className={cn("rounded-2xl bg-muted motion-safe:animate-pulse", className)} />;
}

