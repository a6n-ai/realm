"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { DishCard } from "@/components/landing/health/dish-card";
import type { HealthDish } from "@/lib/landing/health-dishes";
import { isRedMeat } from "@/lib/landing/health-photos";

const KINDS = [
  { key: "all", label: "All dishes", test: () => true },
  { key: "chicken", label: "Chicken", test: (n: string) => /chicken/i.test(n) },
  { key: "seafood", label: "Salmon and shrimp", test: (n: string) => /salmon|shrimp/i.test(n) },
  { key: "beef", label: "Beef and steak", test: isRedMeat },
] as const;
type Kind = (typeof KINDS)[number]["key"];

// Photographed dishes first, beef and steak after the rest (they never lead the page).
const lead = (d: HealthDish) => (d.photo ? 0 : 1) + (isRedMeat(d.name) ? 2 : 0);

/** Every dish in the kitchen's rotation, filtered by what it is built on. Cards slide to their new places (View Transitions),
 *  and simply swap where the browser has none or the visitor asked for less motion. */
export function DishMenu({ dishes }: { dishes: HealthDish[] }) {
  const [kind, setKind] = useState<Kind>("all");
  const test = KINDS.find((k) => k.key === kind)!.test;
  const shown = dishes.filter((d) => test(d.name)).sort((a, b) => lead(a) - lead(b));

  const pick = (next: Kind) => {
    const apply = () => flushSync(() => setKind(next));
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
    document.startViewTransition(apply);
  };

  return (
    <>
      <div className="hg-goals" role="group" aria-label="Show">
        {KINDS.filter((k) => k.key === "all" || dishes.some((d) => k.test(d.name))).map((k) => (
          <button key={k.key} type="button" aria-pressed={k.key === kind} onClick={() => pick(k.key)}>{k.label}</button>
        ))}
      </div>
      <ul className="hg-menu" aria-live="polite">
        {shown.map((d) => <DishCard key={d.id} detail dish={d} tone={dishes.indexOf(d)} style={{ viewTransitionName: `hg-dish-${d.id.replace(/[^a-zA-Z0-9_-]/g, "")}` }} />)}
      </ul>
    </>
  );
}
