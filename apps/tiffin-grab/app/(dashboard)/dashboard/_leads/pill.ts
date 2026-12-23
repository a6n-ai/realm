import { cn } from "@foundry/ui/cn";

/** Geist selectable pill for every admin choice: gray-subtle off, inverted on. Same shape as Badge. */
export function pillClass(on: boolean, className?: string) {
  return cn(
    "inline-flex h-8 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-transparent px-3 text-sm font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40",
    on ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:bg-accent hover:text-foreground",
    className,
  );
}
