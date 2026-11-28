"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DishCard } from "@/components/landing/health/dish-card";
import type { HealthDish } from "@/lib/landing/health-dishes";
import { isRedMeat } from "@/lib/landing/health-photos";

/** The rail shows this many dishes; /menu has the rest. */
const SHOWN = 10;

const by = (key: "protein" | "kcal" | "carbs", dir: 1 | -1) => (a: HealthDish, b: HealthDish) => dir * ((a.macros?.[key] ?? 0) - (b.macros?.[key] ?? 0));
const lead = (d: HealthDish) => (d.photo ? 0 : 1) + (isRedMeat(d.name) ? 2 : 0);
const GOALS = [
  // Menu order, with photographed dishes first and beef and steak after the rest (they never lead the page).
  { key: "menu", label: "From the menu", sort: (a: HealthDish, b: HealthDish) => lead(a) - lead(b) },
  { key: "protein", label: "Most protein", sort: by("protein", -1) },
  { key: "kcal", label: "Fewest calories", sort: by("kcal", 1) },
  { key: "carbs", label: "Fewest carbs", sort: by("carbs", 1) },
] as const;
type Goal = (typeof GOALS)[number]["key"];

/** The dishes as a rail of plates you can drag, step through, or re-rank by what you are eating for. Re-ranking slides the
 *  plates to their new places (View Transitions), and simply swaps where the browser has none or the visitor asked for less motion. */
export function DishRail({ dishes }: { dishes: HealthDish[] }) {
  const [goal, setGoal] = useState<Goal>("menu");
  const [at, setAt] = useState(0);
  const row = useRef<HTMLUListElement>(null);
  const sort = GOALS.find((g) => g.key === goal)!.sort;
  // Ranking by a macro only makes sense for dishes that state theirs. Array sort is stable, so ties keep menu order.
  const shown = (goal === "menu" ? [...dishes] : dishes.filter((d) => d.macros)).sort(sort).slice(0, SHOWN);

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const onScroll = () => setAt(el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pick = (next: Goal) => {
    const apply = () => flushSync(() => { setGoal(next); row.current?.scrollTo({ left: 0 }); });
    if (!document.startViewTransition || calm()) return apply();
    document.startViewTransition(apply);
  };
  const step = (dir: 1 | -1) => {
    const el = row.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: calm() ? "auto" : "smooth" });
  };

  return (
    <>
      <div className="hg-goals" role="group" aria-label="Rank the dishes by">
        {GOALS.map((g) => <button key={g.key} type="button" aria-pressed={g.key === goal} onClick={() => pick(g.key)}>{g.label}</button>)}
      </div>
      <ul ref={row} className="hg-rail" tabIndex={0} aria-label="Dishes">
        {shown.map((d) => <DishCard key={d.id} dish={d} tone={dishes.indexOf(d)} style={{ viewTransitionName: `hg-dish-${d.id.replace(/[^a-zA-Z0-9_-]/g, "")}` }} />)}
      </ul>
      <div className="hg-rail__nav">
        <button type="button" aria-label="Earlier dishes" disabled={at <= 0.01} onClick={() => step(-1)}><ArrowLeft aria-hidden className="size-5" strokeWidth={2.2} /></button>
        <span className="hg-rail__bar" aria-hidden><span style={{ scale: `${Math.max(0.12, at)} 1` }} /></span>
        <button type="button" aria-label="More dishes" disabled={at >= 0.99} onClick={() => step(1)}><ArrowRight aria-hidden className="size-5" strokeWidth={2.2} /></button>
      </div>
    </>
  );
}
