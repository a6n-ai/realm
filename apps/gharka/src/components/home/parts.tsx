import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { ArrowRight } from "lucide-react";
import type { DISHES, PLANS } from "./content";

export const CARD = "rounded-(--ui-radius-card) bg-card shadow-sm";

// shortcut: an empty plate stands in for each photo, until the Figma images are exported.
export function Plate({ className }: { className?: string }) {
  return <div aria-hidden className={cn("aspect-square shrink-0 rounded-full border-8 border-cream bg-tint", className)} />;
}

export function SplitTitle({ as: Tag = "h2", lead, rest, stacked, className = "type-h2 sm:type-h1" }: { as?: "h1" | "h2"; lead: string; rest: string; stacked?: boolean; className?: string }) {
  return (
    <Tag className={cn("text-balance", className)}>
      <span className="font-bold">{lead}</span> <span className={cn("block font-light", !stacked && "sm:inline")}>{rest}</span>
    </Tag>
  );
}

export function PlanCard({ plan, href }: { plan: (typeof PLANS)[number]; href: string }) {
  return (
    <li className={cn(CARD, "mt-16 flex flex-col px-6 pb-6")}>
      <Plate className="-mt-16 w-40 self-center shadow-md" />
      <h3 className="mt-5 type-h3 font-semibold">{plan.name}</h3>
      <p className="mt-2 mb-5 type-body-s text-muted-foreground">{plan.blurb}</p>
      <div className="mt-auto flex items-end justify-between gap-3">
        <p>
          <span className="block type-overline font-semibold text-muted-foreground">From</span>
          <span className="type-title font-semibold">AED {plan.price} a day</span>
        </p>
        <a href={href} aria-label={`Choose ${plan.name}`} className={cn(buttonVariants({ size: "lg" }), "size-11 p-0")}>
          <ArrowRight aria-hidden />
        </a>
      </div>
    </li>
  );
}

export function DishCard({ dish }: { dish: (typeof DISHES)[number] }) {
  return (
    <li className={cn(CARD, "flex items-center gap-4 p-3 lg:mt-14 lg:flex-col lg:gap-0 lg:px-4 lg:pt-0 lg:pb-5 lg:text-center")}>
      <Plate className="w-20 lg:-mt-14 lg:w-32 lg:shadow-md" />
      <div className="lg:mt-4">
        <p className="flex items-center gap-2 type-overline font-semibold text-muted-foreground lg:justify-center">
          <span role="img" aria-label={dish.veg ? "Vegetarian" : "Non-vegetarian"} className={cn("grid size-3.5 place-items-center rounded-[3px] border-[1.5px]", dish.veg ? "border-veg" : "border-nonveg")}>
            <span className={cn("size-1.5 rounded-full", dish.veg ? "bg-veg" : "bg-nonveg")} />
          </span>
          {dish.meal}
        </p>
        <h3 className="mt-1 type-title font-semibold">{dish.name}</h3>
        <p className="mt-1 type-caption text-muted-foreground">
          {dish.kcal} kcal · {dish.protein} g protein
        </p>
      </div>
    </li>
  );
}
