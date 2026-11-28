"use client";

import { useState } from "react";

/** "How many meals a week?": the weekly total for each count. Totals arrive formatted (the money formatter is server-only),
 *  and the figure rolls over when the count changes (keyed, so its CSS entrance replays). */
export function WeekPrice({ options }: { options: { meals: number; total: string }[] }) {
  const [meals, setMeals] = useState(options[Math.floor(options.length / 2)]?.meals ?? 0);
  const current = options.find((o) => o.meals === meals) ?? options[0];
  if (!current) return null;
  return (
    <div className="hg-calc">
      <span className="hg-calc__label" id="hg-calc-label">Meals a week</span>
      <div className="hg-calc__opts" role="group" aria-labelledby="hg-calc-label">
        {options.map((o) => <button key={o.meals} type="button" aria-pressed={o.meals === meals} onClick={() => setMeals(o.meals)}>{o.meals}</button>)}
      </div>
      <p className="hg-calc__total" aria-live="polite">
        <strong key={current.meals} className="hg-roll">{current.total}</strong>
        <span>a week</span>
      </p>
    </div>
  );
}
