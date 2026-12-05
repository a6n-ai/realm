"use client";
import { useState } from "react";
import { Stepper } from "@/components/kit";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { saveDeliveryMeals } from "@/lib/deliveries/customer-actions";
import { actionAvailability, humanDate } from "@/lib/deliveries/view";
import { splitMeals } from "@/lib/menu/split-meals";
import { unitCount } from "@/lib/orders/ordering";
import { useSheetUi } from "./sheet-ui";
import type { ActionSheetProps } from "./types";
import { useCommit } from "./use-commit";

const NO_MENU = "This week's menu isn't released yet.";

/**
 * Meals per dish for one delivery. Before the cutoff the unchosen meals are previewed as ours;
 * staff past it start from what goes out and must account for every meal.
 */
export function MealCountSheet({ trip, plan, open, onDone, ui, staff = false }: ActionSheetProps & { staff?: boolean }) {
  const U = useSheetUi(ui);
  const { pending, error, run } = useCommit(onDone);
  const [now] = useState(() => Date.now());
  const past = staff && isCutoffPassed(trip.cutoffAt, now);
  const noMenu = !trip.meals || trip.meals.state === "no-menu";
  const dishes = trip.meals?.dishes ?? [];
  const units = trip.meals?.units ?? trip.units;
  const [counts, setCounts] = useState(() => dishes.map((d) => (past ? d.chosen + d.auto : d.chosen)));
  const total = counts.reduce((sum, n) => sum + n, 0);
  const left = units - total;
  const auto = past ? [] : splitMeals(units, dishes.map((d) => d.dishPublicId), new Map(dishes.map((d, i) => [d.dishPublicId, counts[i]!]))).map((m) => m.auto);
  const pick = actionAvailability(trip, now, plan.ctx).pick;

  const blocked = noMenu ? undefined
    : !trip.deliveryId ? "This delivery can't be changed."
    : past ? (left !== 0 ? `Account for all ${units} meals` : undefined)
    : !pick.ok ? pick.why!
    : left < 0 ? `This delivery holds ${units} meals`
    : undefined;
  const summary = past ? (left === 0 ? `All ${units} meals accounted for` : `Account for all ${units} meals (${total} now)`)
    : left > 0 ? `We'll choose ${unitCount(left, "meal")} for you`
    : left === 0 ? `All ${units} meals chosen`
    : null;

  const save = () =>
    run(
      () => saveDeliveryMeals(trip.deliveryId!, dishes.map((d, i) => ({ dishPublicId: d.dishPublicId, quantity: counts[i]! }))),
      () => `Meals saved for ${humanDate(trip.date)}.`,
    );

  return (
    <U.Shell
      open={open}
      onClose={() => onDone()}
      title={`Choose meals · ${humanDate(trip.date)}`}
      footer={<U.PrimaryButton pending={pending} disabled={noMenu || pending} disabledReason={blocked} onClick={() => void save()}>Save meals</U.PrimaryButton>}
    >
      <div className="flex flex-col gap-4 pb-2">
        {error && <U.Notice tone="error">{error}</U.Notice>}
        {noMenu ? <U.Notice>{NO_MENU}</U.Notice> : (
          <>
            {summary && <p aria-live="polite" className="text-sm font-semibold">{summary}</p>}
            <ul aria-label="Dishes" className="flex flex-col gap-3">
              {dishes.map((d, i) => (
                <li key={d.dishPublicId} className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{d.name}</span>
                    {auto[i] ? <span className="block text-xs text-[var(--muted-foreground)]">{staff ? `${auto[i]} auto` : `${auto[i]} picked for you`}</span> : null}
                  </span>
                  <Stepper label={d.name} value={counts[i]!} max={counts[i]! + Math.max(0, left)} onChange={(n) => setCounts((c) => c.map((v, j) => (j === i ? n : v)))} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </U.Shell>
  );
}
