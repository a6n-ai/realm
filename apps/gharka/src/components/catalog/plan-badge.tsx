import { cn } from "@foundry/ui/cn";
import { BADGE_COLORS, type BadgeColor, type PlanBadgeData } from "../../lib/catalog/plan-badge";

// Each pair is a tint with its ink from the app tokens, so contrast holds in light and dark.
const TONES: Record<BadgeColor, string> = {
  green: "bg-tint text-brand",
  amber: "bg-amber-tint text-amber-ink",
  red: "bg-terracotta-tint text-destructive",
  blue: "bg-sky-tint text-sky-ink",
  purple: "bg-plum-tint text-plum-ink",
  grey: "bg-muted text-muted-foreground",
};

export const toneOf = (name: string | null): string => TONES[BADGE_COLORS.find((c) => c === name) ?? "green"];

/** A plan's badge, or nothing when it has no text. The text renders as text, never as markup. */
export function PlanBadge({ plan, className }: { plan: PlanBadgeData; className?: string }) {
  if (!plan.tagLabel) return null;
  return <span className={cn("inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-xs leading-5 font-semibold whitespace-nowrap", toneOf(plan.tagColor), className)}>{plan.tagLabel}</span>;
}
