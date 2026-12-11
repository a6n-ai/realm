import { Link } from "@tanstack/react-router";
import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import dietNonVeg from "../../assets/icons/diet-nonveg.svg";
import dietVeg from "../../assets/icons/diet-veg.svg";
import type { DISHES, Dish, PLANS } from "./content";

export const CARD = "rounded-[1.75rem] bg-card shadow-card";
export const PAGE = "mx-auto w-full max-w-[90rem] px-5 sm:px-8 xl:px-20";

/* Figma exports each plate with its drop shadow baked in: 10px above, 24px each side
   and 38px below the plate itself, at every size. The box is the plate; the image overhangs it. */
export function Plate({ src, className, faded, eager, srcSet, sizes }: { src: string; className?: string; faded?: boolean; eager?: boolean; srcSet?: string; sizes?: string }) {
  return (
    <div aria-hidden data-plate className={cn("relative aspect-square shrink-0", faded && "opacity-55", className)}>
      <img src={src} srcSet={srcSet} sizes={sizes} alt="" loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} className="absolute -top-2.5 -right-6 -bottom-[38px] -left-6 h-[calc(100%+48px)] max-w-none w-[calc(100%+48px)]" />
    </div>
  );
}

/** Marks the plate that travels to the plan page. One at a time: two would make the browser drop the transition. */
export function carryPlate(plate: Element | null | undefined) {
  document.querySelector("[data-carry]")?.removeAttribute("data-carry");
  plate?.setAttribute("data-carry", "");
}

// Card plates are 130-224px wide with their shadow; only dense screens need the full file.
const PLATE_SIZES = "(min-width: 640px) 224px, 136px";

export function DietMark({ veg }: { veg: boolean }) {
  return <img src={veg ? dietVeg : dietNonVeg} alt={veg ? "Vegetarian" : "Non-vegetarian"} className="size-4 shrink-0" />;
}

export function SplitTitle({ as: Tag = "h2", lead, rest, stacked, inline, className = "type-h2 sm:type-h1" }: { as?: "h1" | "h2"; lead: string; rest: string; stacked?: boolean; inline?: boolean; className?: string }) {
  return (
    <Tag className={cn("text-balance", className)}>
      <span className="font-bold">{lead}</span> <span className={cn("font-light", !inline && "block", !inline && !stacked && "sm:inline")}>{rest}</span>
    </Tag>
  );
}

export function PlanCard({ plan }: { plan: (typeof PLANS)[number] }) {
  return (
    <li data-card className={cn(CARD, "relative grid grid-cols-[5.5rem_minmax(0,1fr)] content-start gap-x-4 gap-y-1.5 p-4 sm:mt-18 sm:flex sm:flex-col sm:gap-3 sm:px-6 sm:pt-0 sm:pb-6")}>
      <Plate src={plan.plate} srcSet={`${plan.small} 240w, ${plan.plate} 448w`} sizes={PLATE_SIZES} className="row-span-3 w-22 self-center sm:-mt-16 sm:mb-2.5 sm:w-44" />
      <h3 className="type-h3 font-semibold">{plan.name}</h3>
      <p className="type-body-s text-muted-foreground">{plan.blurb}</p>
      <div className="mt-auto flex items-end justify-between gap-3 pt-2">
        <p>
          <span className="block type-overline font-semibold text-muted-foreground">From</span>
          <span className="type-title font-semibold">AED {plan.price} a day</span>
        </p>
        <span aria-hidden className={cn(buttonVariants({ size: "lg" }), "size-11 p-0")}>
          <ArrowRight />
        </span>
      </div>
      {/* One link over the whole card, so what lifts on hover is also what you press. */}
      <Link to="/plan" search={{ plan: plan.id }} onClick={(e) => !(e.metaKey || e.ctrlKey || e.shiftKey) && carryPlate(e.currentTarget.closest("li")?.querySelector("[data-plate]"))} aria-label={`Choose ${plan.name}`} className="absolute inset-0 rounded-[1.75rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
    </li>
  );
}

/** Home "On the menu" card: a row on mobile, the Figma PlateCard from lg. */
export function DishCard({ dish }: { dish: (typeof DISHES)[number] }) {
  return (
    <li className={cn(CARD, "flex items-center gap-4 p-3 lg:mt-15 lg:flex-col lg:gap-0 lg:px-5 lg:pt-0 lg:pb-6 lg:text-center")}>
      <Plate src={dish.plate} srcSet={`${dish.small} 240w, ${dish.plate} 392w`} sizes="(min-width: 1024px) 196px, 128px" className="w-20 lg:-mt-15 lg:w-37" />
      <div className="lg:mt-10">
        <p className="flex items-center gap-2 type-overline font-semibold text-muted-foreground lg:justify-center">
          <DietMark veg={dish.veg} />
          {dish.meal}
        </p>
        <h3 className="mt-2 type-title font-semibold">{dish.name}</h3>
        <p className="mt-2 type-caption text-muted-foreground">
          {dish.kcal} kcal · {dish.protein} g protein
        </p>
      </div>
    </li>
  );
}

/** Menu page PlateCard. */
export function MenuDishCard({ dish }: { dish: Dish }) {
  return (
    <li className={cn(CARD, "mt-15 flex flex-col items-center gap-2 px-5 pb-6 text-center")}>
      <Plate src={dish.plate} faded={dish.placeholder} className="-mt-15 mb-8 w-37" />
      <p className="flex items-center gap-2 type-overline font-semibold text-muted-foreground">
        <DietMark veg={dish.veg} />
        {dish.cuisine}
      </p>
      <h3 className="type-title font-semibold text-balance">{dish.name}</h3>
      <p className="type-caption text-muted-foreground">
        {dish.kcal} kcal · {dish.protein} g protein
      </p>
    </li>
  );
}

// Selectable tiles shared by the plan builder and the menu. Selected = brand ink, per the Figma Pill / Tile sets.
const CHOICE = "border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed";
const ON = "border-ink bg-ink text-cream";
const OFF = "border-border bg-card text-foreground hover:border-ink/40";

export function Pill({ selected, disabled, onClick, children }: { selected?: boolean; disabled?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={selected} disabled={disabled} onClick={onClick} className={cn(CHOICE, "min-h-11 rounded-full px-4.5 py-2.5 type-label font-medium whitespace-nowrap disabled:opacity-45", selected ? ON : OFF)}>
      {children}
    </button>
  );
}

export function DateTile({ date, selected, disabled, onClick }: { date: Date; selected?: boolean; disabled?: boolean; onClick?: () => void }) {
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(date);
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      aria-label={part({ weekday: "long", day: "numeric", month: "long" })}
      className={cn(CHOICE, "flex h-21.5 w-18 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl", selected ? ON : disabled ? "border-dashed border-border bg-transparent text-muted-foreground opacity-50" : OFF)}
    >
      <span className={cn("type-overline font-semibold", selected ? "text-on-dark-soft" : "text-muted-foreground")}>{part({ weekday: "short" })}</span>
      <span className={cn("type-h3 font-semibold", disabled && "text-muted-foreground line-through")}>{part({ day: "numeric" })}</span>
      <span className={cn("type-caption", selected ? "text-on-dark-soft" : "text-muted-foreground")}>{part({ month: "short" })}</span>
    </button>
  );
}
