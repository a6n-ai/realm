import { cn } from "@foundry/ui/cn";

export const aed = (n: number, dp = 2) => `AED ${n.toFixed(dp)}`;
export const g = (n: number) => `${Math.round(n)} g`;

// The Indian food-label mark: green square for veg, brown for non-veg.
export function VegMark({ veg }: { veg: boolean }) {
  return (
    <span role="img" aria-label={veg ? "Vegetarian" : "Non-vegetarian"} className={cn("inline-grid size-3.5 shrink-0 place-items-center rounded-[3px] border-[1.5px]", veg ? "border-veg" : "border-nonveg")}>
      <span className={cn("size-1.5 rounded-full", veg ? "bg-veg" : "bg-nonveg")} />
    </span>
  );
}
