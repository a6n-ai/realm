import { cn } from "@foundry/ui/cn";
import { Star } from "lucide-react";

export const STAR_ON = "fill-warning text-warning";

/** A saved rating, read only. */
export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden className={cn(className, n <= rating ? STAR_ON : "text-muted-foreground/40")} />
      ))}
    </span>
  );
}
