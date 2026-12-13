import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import type { DishRow } from "../../lib/catalog/public.fns";
import { ingredientsFor, type PublicPlan, type PublicSize } from "../../lib/catalog/public";
import { DietMark } from "../home/parts";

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
/** `plan` lists that plan's recipe; without it a row names everything in any of them, and says so. */
export function DishList({ dishes, plan }: { dishes: DishRow[]; plan?: string }) {
  return (
    <ul className="grid sm:grid-cols-2 sm:gap-x-8 lg:grid-cols-3">
      {dishes.map((d) => (
        <li key={d.slug} className="border-t border-border">
          <Link to="/dishes/$slug" params={{ slug: d.slug }} className="group flex h-full flex-col gap-1.5 rounded-sm py-4 focus-visible:outline-2 focus-visible:outline-ring active:opacity-70">
            <span className="flex items-start gap-2">
              <span className="mt-1.5">
                <DietMark veg={d.veg} />
              </span>
              <h3 className="type-title font-semibold text-balance group-hover:text-brand">{d.name}</h3>
            </span>
            <p className="pl-6 type-body-s text-muted-foreground">{ingredientsFor(d, plan).join(", ")}</p>
            {!plan && d.planIngredients && <p className="pl-6 type-caption text-muted-foreground">Varies by plan</p>}
          </Link>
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
