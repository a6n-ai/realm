import { cn } from "@foundry/ui/cn";
import type { LucideIcon } from "lucide-react";

export const TINTS = {
  green: "bg-tint text-brand",
  orange: "bg-terracotta-tint text-terracotta",
  blue: "bg-sky-tint text-sky-ink",
  plum: "bg-plum-tint text-plum-ink",
  amber: "bg-amber-tint text-amber-ink",
  gray: "bg-muted text-muted-foreground",
} as const;
export type Tint = keyof typeof TINTS;

/** A coloured square behind an icon: the customer app's rows and tiles. */
export function IconTile({ Icon, tint, className }: { Icon: LucideIcon; tint: Tint; className?: string }) {
  return (
    <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", TINTS[tint], className)}>
      <Icon aria-hidden className="size-5" />
    </span>
  );
}
