import { Link } from "@tanstack/react-router";
import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { ArrowRight } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import dietNonVeg from "../../assets/icons/diet-nonveg.svg";
import dietVeg from "../../assets/icons/diet-veg.svg";
import plateFrame from "../../assets/plates/frame.webp";
import { Photo } from "../photo";
import type { PlanCardData } from "../../lib/home-plans";
import { PlanBadge } from "../catalog/plan-badge";
import type { DISHES, Dish } from "./content";

export const CARD = "rounded-[1.75rem] bg-card shadow-card";
export const PAGE = "mx-auto w-full max-w-[90rem] px-5 sm:px-8 xl:px-20";

/* Figma exports each plate with its drop shadow baked in: 10px above, 24px each side
   and 38px below the plate itself, at every size. The box is the plate; the image overhangs it. */
export function Plate({ src, className, faded, eager, srcSet, sizes }: { src: string; className?: string; faded?: boolean; eager?: boolean; srcSet?: string; sizes?: string }) {
  return (
    <div aria-hidden data-plate className={cn("relative aspect-square shrink-0", faded && "opacity-55", className)}>
      <Photo src={src} srcSet={srcSet} sizes={sizes} alt="" loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} className="absolute -top-2.5 -right-6 -bottom-[38px] -left-6 h-[calc(100%+48px)] max-w-none w-[calc(100%+48px)]" />
    </div>
  );
}

/** Marks the plate that travels to the plan page. One at a time: two would make the browser drop the transition. */
export function carryPlate(plate: Element | null | undefined) {
  document.querySelector("[data-carry]")?.removeAttribute("data-carry");
  plate?.setAttribute("data-carry", "");
}

/** A dish picture staff uploaded: any shape or background, cropped to a round plate. Never give one to Plate, which is for our own cutouts. */
export function RoundPicture({ src, alt = "", eager, className, style }: { src: string; alt?: string; eager?: boolean; className?: string; style?: CSSProperties }) {
  return <img src={src} alt={alt} loading={eager ? "eager" : "lazy"} width={448} height={448} style={style} className={cn("aspect-square h-auto shrink-0 rounded-full object-cover shadow-plate", className)} />;
}

/* frame.webp is one of our 448px cutouts with its middle cut away: the plate is 352px of it, 48px in from the left and 20px down.
   The box is the plate and the shadow overhangs it, as with Plate; `fill` keeps the shadow inside the box. */
/** A plan photo staff uploaded, set into our brass plate so it matches the built-in plans. */
export function PhotoPlate({ src, eager, fill, className, style }: { src: string; eager?: boolean; fill?: boolean; className?: string; style?: CSSProperties }) {
  return (
    <span aria-hidden data-plate className={cn("relative block aspect-square shrink-0", className)} style={style}>
      <span data-thali className={cn("absolute block", fill ? "inset-0" : "-top-[5.68%] -left-[13.64%] size-[127.27%]")}>
        <img src={src} alt="" loading={eager ? "eager" : "lazy"} className="absolute top-[8.9%] left-[15.2%] size-[69.6%] max-w-none rounded-full bg-brass object-cover" />
        <Photo src={plateFrame} alt="" loading={eager ? "eager" : "lazy"} className="absolute inset-0 size-full max-w-none" />
      </span>
    </span>
  );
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

export function PlanCard({ plan }: { plan: PlanCardData }) {
  return (
    <li data-card className={cn(CARD, "relative mt-10 flex min-w-0 flex-col gap-2 rounded-2xl px-3 pb-4 sm:mt-18 sm:gap-3 sm:rounded-[1.75rem] sm:px-6 sm:pb-6")}>
      {plan.image ? (
        <PhotoPlate src={plan.image} className="-mt-10 w-28 self-center sm:-mt-16 sm:mb-2.5 sm:w-44" />
      ) : (
        <Plate src={plan.plate} srcSet={plan.small ? `${plan.small} 240w, ${plan.plate} 448w` : undefined} sizes={plan.small ? PLATE_SIZES : undefined} className="-mt-10 w-28 self-center sm:-mt-16 sm:mb-2.5 sm:w-44" />
      )}
      <h3 className="type-title font-semibold sm:type-h3">{plan.name}</h3>
      <PlanBadge plan={plan} />
      {plan.description && <p className="type-body-s text-muted-foreground max-sm:hidden">{plan.description}</p>}
      {plan.kcal && (
        <p className="type-caption text-muted-foreground tabular-nums max-sm:hidden">
          {plan.kcal[0] === plan.kcal[1] ? plan.kcal[0].toLocaleString("en-GB") : `${plan.kcal[0].toLocaleString("en-GB")} to ${plan.kcal[1].toLocaleString("en-GB")}`} kcal a day
        </p>
      )}
      <div className="mt-auto flex items-end justify-between gap-3 pt-2">
        <p>
          <span className="block type-caption text-muted-foreground">From</span>
          <span className="type-label font-semibold sm:type-title">{plan.fromAed === null ? "See sizes" : `AED ${plan.fromAed} a day`}</span>
        </p>
        <span aria-hidden className={cn(buttonVariants({ size: "lg" }), "size-11 p-0 max-sm:hidden")}>
          <ArrowRight />
        </span>
      </div>
      {/* One link over the whole card, so what lifts on hover is also what you press. */}
      <Link to="/plan" search={{ plan: plan.key }} onClick={(e) => !(e.metaKey || e.ctrlKey || e.shiftKey) && carryPlate(e.currentTarget.closest("li")?.querySelector("[data-plate]"))} aria-label={`Choose ${plan.name}`} className="absolute inset-0 rounded-[1.75rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
    </li>
  );
}

/** Home "On the menu" card: the Figma PlateCard, two to a row on a phone. */
export function DishCard({ dish }: { dish: (typeof DISHES)[number] }) {
  return (
    <li className={cn(CARD, "mt-10 flex min-w-0 flex-col items-center rounded-2xl px-3 pb-4 text-center lg:mt-15 lg:rounded-[1.75rem] lg:px-5 lg:pb-6")}>
      <Plate src={dish.plate} srcSet={`${dish.small} 240w, ${dish.plate} 392w`} sizes="(min-width: 1024px) 196px, 128px" className="-mt-10 w-28 lg:-mt-15 lg:w-37" />
      <p className="mt-8 flex items-center justify-center gap-1.5 type-caption text-muted-foreground lg:mt-10">
        <DietMark veg={dish.veg} />
        {dish.meal.split(" · ")[0]}
      </p>
      <h3 className="mt-2 type-label font-semibold text-balance lg:type-title">{dish.name}</h3>
      <p className="mt-2 type-caption text-muted-foreground">
        {dish.kcal} kcal, {dish.protein} g protein
      </p>
    </li>
  );
}

/** Menu page PlateCard. A dish with no photo yet is a text card, not an empty plate. */
export function MenuDishCard({ dish }: { dish: Dish }) {
  const photo = !dish.placeholder;
  return (
    <li className={cn(CARD, "flex min-w-0 flex-col items-center justify-center gap-2 rounded-2xl px-3 pb-4 text-center sm:rounded-[1.75rem] sm:px-5 sm:pb-6", photo ? "mt-10 sm:mt-15" : "mt-3 pt-4 sm:pt-6")}>
      {photo && <Plate src={dish.plate} className="-mt-10 mb-6 w-28 sm:-mt-15 sm:w-37" />}
      <p className="flex items-center gap-1.5 type-caption text-muted-foreground">
        <DietMark veg={dish.veg} />
        {dish.cuisine}
      </p>
      <h3 className="type-label font-semibold break-words text-balance sm:type-title">{dish.name}</h3>
      <p className="type-caption text-muted-foreground">
        {dish.kcal} kcal, {dish.protein} g protein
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
      className={cn(CHOICE, "flex h-21.5 w-18 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl", selected ? ON : disabled ? "border-dashed border-border bg-transparent text-muted-foreground opacity-50" : OFF)}
    >
      <span className={cn("type-overline font-semibold", selected ? "text-on-dark-soft" : "text-muted-foreground")}>{part({ weekday: "short" })}</span>
      <span className={cn("type-h3 font-semibold", disabled && "text-muted-foreground line-through")}>{part({ day: "numeric" })}</span>
      <span className={cn("type-caption", selected ? "text-on-dark-soft" : "text-muted-foreground")}>{part({ month: "short" })}</span>
    </button>
  );
}
