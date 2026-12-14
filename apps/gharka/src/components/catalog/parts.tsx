import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { DishRow } from "../../lib/catalog/public.fns";
import { ingredientsFor, nutritionText, type Section, sectionText } from "../../lib/catalog/dish-search";
import type { PublicPlan, PublicSize } from "../../lib/catalog/public";
import type { DishSearch } from "../../lib/catalog/schemas";
import { PORTION_OF } from "../../lib/plan-builder";
import { CARD, DietMark } from "../home/parts";
import { DishPicture, hasPicture } from "./pictures";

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

/**
 * Dish cards, two to a row on a phone. Ingredients are real text, so a search engine reads what a
 * customer reads. `plan` lists that plan's recipe; without it a card names everything in any of them.
 */
export function DishList({ dishes, plan }: { dishes: DishRow[]; plan?: string }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
      {dishes.map((d) => (
        <li key={d.slug} data-card className={cn(CARD, "relative flex min-w-0 flex-col overflow-hidden rounded-2xl sm:rounded-[1.75rem]")}>
          {/* A dish with no photo is a text card: a row of empty plates says nothing and pushes the food down. */}
          {hasPicture(d) && (
            <div className="flex justify-center bg-secondary py-4 sm:py-6">
              <DishPicture name={d.name} image={d.image} className="w-24 sm:w-32" />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3 sm:p-4">
            <p className="flex items-center gap-1.5 type-caption text-muted-foreground">
              <DietMark veg={d.veg} />
              {d.region}
            </p>
            <h3 className="type-label font-semibold break-words text-balance sm:type-title">
              <Link to="/dishes/$slug" params={{ slug: d.slug }} className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring sm:after:rounded-[1.75rem]">
                {d.name}
              </Link>
            </h3>
            <p className="line-clamp-3 type-caption text-muted-foreground">{ingredientsFor(d, plan).join(", ")}</p>
            <p className="mt-auto pt-1 type-caption font-semibold tabular-nums">
              {nutritionText(d, plan)}
              {!plan && d.planIngredients && <span className="block font-normal text-muted-foreground">Recipe varies by plan</span>}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One block per meal: a rule, the meal and what is in it, then its dishes. `see` links on to the whole meal. */
export function DishSections({ sections, plan, veg, title, see }: { sections: Section<DishRow>[]; plan?: string; veg?: boolean; title: (label: string) => string; see?: boolean }) {
  return sections.map((s) => (
    <section key={s.key} aria-label={s.label} className="mt-10 border-t border-ink/15 pt-6">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-1 pb-5">
        <div className="min-w-0">
          <h2 className="type-h2 font-bold">{title(s.label)}</h2>
          <p className="mt-1 max-w-2xl type-body-s text-muted-foreground tabular-nums">{sectionText(s)}</p>
        </div>
        {see && s.total > s.dishes.length && (
          <Link to="/dishes" search={{ plan, veg: veg || undefined, meal: s.key }} className={cn(TEXT_LINK, "underline underline-offset-4")}>
            See all {s.total} {s.label.toLowerCase()} dishes
          </Link>
        )}
      </div>
      <DishList dishes={s.dishes} plan={plan} />
    </section>
  ));
}

/** Numbered pages as real links, so each page has an address a search engine can follow. */
export function Pages({ search, page, pages }: { search: DishSearch; page: number; pages: number }) {
  if (pages < 2) return null;
  const item = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-border bg-card px-3 type-label font-medium tabular-nums hover:border-ink/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  const to = (n: number) => ({ ...search, page: n > 1 ? n : undefined });
  return (
    <nav aria-label="Pages" className="flex flex-wrap justify-center gap-2 pt-10">
      {page > 1 && (
        <Link to="/dishes" search={to(page - 1)} hash="results" className={item}>
          Previous
        </Link>
      )}
      {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
        <Link key={n} to="/dishes" search={to(n)} hash="results" aria-label={`Page ${n}`} aria-current={n === page ? "page" : undefined} className={cn(item, n === page && "border-ink bg-ink text-cream")}>
          {n}
        </Link>
      ))}
      {page < pages && (
        <Link to="/dishes" search={to(page + 1)} hash="results" className={item}>
          Next
        </Link>
      )}
    </nav>
  );
}

const TIER_NAME = { S: "Small", M: "Medium", L: "Large" } as const;
const kcalText = ([min, max]: PublicSize["kcal"]) => (min === max ? min.toLocaleString("en-GB") : `${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}`);

/**
 * A plan's sizes: pick Small, Medium or Large, then read its calories and the price of each meal pick.
 * Every size stays in the page, hidden until picked, so a search engine still reads all the prices.
 */
export function PlanSizes({ plan }: { plan: PublicPlan }) {
  const tiers = (["S", "M", "L"] as const).filter((t) => plan.sizes.some((s) => s.tier === t));
  const [picked, setPicked] = useState<(typeof tiers)[number]>("M");
  const open = tiers.includes(picked) ? picked : tiers[0];
  if (!open) return <p className="type-body text-muted-foreground">This plan is not on sale yet.</p>;
  const meals = Math.max(...plan.sizes.map((s) => s.meals.length));
  return (
    <div>
      <fieldset className="flex rounded-full bg-secondary p-1">
        <legend className="sr-only">{plan.name} size</legend>
        {tiers.map((t) => (
          <label key={t} className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-full type-label font-medium has-checked:bg-ink has-checked:text-cream has-focus-visible:outline-2 has-focus-visible:outline-ring">
            <input type="radio" name={`size-${plan.key}`} value={t} checked={t === open} onChange={() => setPicked(t)} className="sr-only" />
            {TIER_NAME[t]}
          </label>
        ))}
      </fieldset>
      {tiers.map((t) => {
        const sizes = plan.sizes.filter((s) => s.tier === t);
        const kcal = new Set(sizes.map((s) => kcalText(s.kcal)));
        return (
          <div key={t} hidden={t !== open}>
            <h3 className="sr-only">
              {plan.name}, {TIER_NAME[t]}
            </h3>
            <dl className="flex gap-10 pt-5 pb-4 tabular-nums">
              {kcal.size === 1 && (
                <div className="flex flex-col-reverse">
                  <dt className="type-caption text-muted-foreground">calories a day</dt>
                  <dd className="type-h2 font-bold">{[...kcal][0]}</dd>
                </div>
              )}
              {plan.protein[PORTION_OF[t]] ? (
                <div className="flex flex-col-reverse">
                  <dt className="type-caption text-muted-foreground">protein</dt>
                  <dd className="type-h2 font-bold">{plan.protein[PORTION_OF[t]]} g</dd>
                </div>
              ) : null}
            </dl>
            <ul>
              {sizes.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-4 border-t border-border py-3">
                  <div className="min-w-0">
                    <p className="type-label font-medium">{s.meals.length === meals ? `All ${meals} meals` : s.meals.join(", ")}</p>
                    {kcal.size > 1 && <p className="type-caption text-muted-foreground tabular-nums">{kcalText(s.kcal)} kcal</p>}
                  </div>
                  <p className="shrink-0 text-right tabular-nums">
                    <span className="block type-label font-semibold">AED {s.priceAed} a day</span>
                    {s.fromAed < s.priceAed && <span className="block type-caption text-muted-foreground">fewer meals from AED {s.fromAed}</span>}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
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
