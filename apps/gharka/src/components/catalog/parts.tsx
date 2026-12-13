import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import type { DishRow } from "../../lib/catalog/public.fns";
import { ingredientsFor, nutritionText } from "../../lib/catalog/dish-search";
import type { PublicPlan, PublicSize } from "../../lib/catalog/public";
import { CARD, DietMark } from "../home/parts";
import { DishPicture } from "./pictures";

export const TEXT_LINK = "inline-flex min-h-11 items-center rounded-sm type-label font-medium hover:text-brand focus-visible:outline-2 focus-visible:outline-ring";

export function Crumbs({ trail, current }: { trail: { label: string; to: "/plans" | "/dishes" }[]; current: string }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-x-2 type-label text-muted-foreground">
        {trail.map((c) => (
          <li key={c.to} className="flex items-center gap-2">
            <Link to={c.to} className={TEXT_LINK}>
              {c.label}
            </Link>
            <span aria-hidden>/</span>
          </li>
        ))}
        <li aria-current="page" className="text-foreground">
          {current}
        </li>
      </ol>
    </nav>
  );
}

export function byCategory(dishes: DishRow[]) {
  const groups = new Map<string, { key: string; label: string; dishes: DishRow[] }>();
  for (const d of dishes) {
    const g = groups.get(d.category) ?? { key: d.category, label: d.categoryLabel, dishes: [] };
    g.dishes.push(d);
    groups.set(d.category, g);
  }
  return [...groups.values()];
}

/** Every dish is a plain link with its ingredients in the text, so a search engine reads what a customer reads. */
/**
 * Dish cards: a row on a phone, a tall card from `sm`. Ingredients are real text, so a search engine reads
 * what a customer reads. `plan` lists that plan's recipe; without it a card names everything in any of them.
 */
export function DishList({ dishes, plan }: { dishes: DishRow[]; plan?: string }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">
      {dishes.map((d) => (
        <li key={d.slug} data-card className={cn(CARD, "relative flex gap-4 p-4 [contain-intrinsic-size:auto_18rem] [content-visibility:auto] sm:flex-col sm:gap-0 sm:overflow-hidden sm:p-0")}>
          <div className="flex shrink-0 items-start justify-center sm:bg-secondary sm:py-7">
            <DishPicture name={d.name} image={d.image} className="w-20 sm:w-36" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:p-5">
            <p className="flex items-center gap-2 type-caption text-muted-foreground">
              <DietMark veg={d.veg} />
              {[d.categoryLabel, d.region].filter(Boolean).join(", ")}
            </p>
            <h3 className="type-title font-semibold text-balance">
              <Link to="/dishes/$slug" params={{ slug: d.slug }} className="after:absolute after:inset-0 after:rounded-[1.75rem] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring">
                {d.name}
              </Link>
            </h3>
            <p className="type-body-s text-muted-foreground">{ingredientsFor(d, plan).join(", ")}</p>
            <p className="mt-auto flex flex-wrap gap-x-3 pt-1 type-caption font-semibold tabular-nums">
              <span>{nutritionText(d, plan)}</span>
              {!plan && d.planIngredients && <span className="font-normal text-muted-foreground">Varies by plan</span>}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const TIER_NAME = { S: "Small", M: "Medium", L: "Large" } as const;
const kcalText = ([min, max]: PublicSize["kcal"]) => (min === max ? min.toLocaleString("en-GB") : `${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}`);

export function SizeTable({ plan, caption }: { plan: PublicPlan; caption: string }) {
  if (!plan.sizes.length) return <p className="type-body text-muted-foreground">This plan is not on sale yet.</p>;
  const shared = new Set(plan.sizes.map((s) => s.tier)).size < plan.sizes.length;
  const cell = "border-t border-border py-3 pr-3 align-top last:pr-0 last:text-right";
  const head = "pb-2 pr-3 type-caption font-normal text-muted-foreground last:pr-0 last:text-right";
  return (
    <table className="w-full border-collapse text-left tabular-nums">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col" className={head}>Size</th>
          <th scope="col" className={head}>Calories a day</th>
          <th scope="col" className={cn(head, "max-sm:hidden")}>Protein</th>
          <th scope="col" className={head}>Price a day</th>
        </tr>
      </thead>
      <tbody>
        {plan.sizes.map((s) => (
          <tr key={s.id}>
            <th scope="row" className={cn(cell, "type-label font-semibold")}>{shared ? s.name : TIER_NAME[s.tier]}</th>
            <td className={cn(cell, "type-body-s")}>{kcalText(s.kcal)}</td>
            <td className={cn(cell, "type-body-s max-sm:hidden")}>{plan.protein[s.tier] ? `${plan.protein[s.tier]} g` : ""}</td>
            <td className={cn(cell, "type-body-s")}>
              <span className="block type-label font-semibold">AED {s.priceAed}</span>
              {s.fromAed < s.priceAed && <span className="block type-caption text-muted-foreground">fewer meals from AED {s.fromAed}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Missing({ what, to }: { what: string; to: "/plans" | "/dishes" }) {
  return (
    <main className="grid flex-1 place-content-center justify-items-center gap-3 px-5 py-24 text-center">
      <h1 className="type-h2 font-bold">That {what} is not on the menu</h1>
      <Link to={to} className={TEXT_LINK}>
        See all {what === "dish" ? "dishes" : "plans"}
      </Link>
    </main>
  );
}
