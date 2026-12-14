import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle } from "@foundry/ui/sheet";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { formatDay, fromIso } from "../../../lib/plan-builder";
import { chooseMyDishFn, type myDayMealsFn } from "../../../lib/subscribe/me.fns";
import { DishThumb } from "../../catalog/pictures";
import { DietMark } from "../../home/parts";
import { useSheetSide } from "../use-sheet";

export type DayMeals = NonNullable<Awaited<ReturnType<typeof myDayMealsFn>>>;

const WHY: Record<string, string> = { too_late: "The cut-off for this day has passed.", not_offered: "That dish is no longer on the menu." };

/** One group per meal; a tap saves the choice. A meal with a single dish has nothing to choose. */
export function MealSheet({ orderId, date, meals, open, onClose, onChanged }: { orderId: string; date: string; meals: DayMeals | null; open: boolean; onClose: () => void; onChanged: () => Promise<unknown> }) {
  const side = useSheetSide();
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(category: string, dishId: string) {
    setSaving(dishId);
    setError(null);
    try {
      const res = await chooseMyDishFn({ data: { orderId, date, category, dishId } });
      if (!res.ok) setError(WHY[res.code] ?? "Could not save. Try again.");
      await onChanged();
    } catch {
      setError("Could not save. Try again.");
    } finally {
      setSaving(null);
    }
  }

  if (!meals)
    return (
      <Sheet side={side} open={open} onOpenChange={(next) => !next && onClose()}>
        <SheetContent>
          <SheetTitle className="px-5 pt-5 type-h4 font-semibold">Menu not released yet</SheetTitle>
          <p className="px-5 pt-1 pb-[calc(1.5rem+env(safe-area-inset-bottom))] type-body text-muted-foreground">
            You can pick your dishes for {formatDay(fromIso(date))} once the kitchen releases that week's menu.
          </p>
        </SheetContent>
      </Sheet>
    );

  return (
    <Sheet side={side} open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent>
        <SheetTitle className="px-5 pt-5 type-h4 font-semibold">Edit meal</SheetTitle>
        <p className="px-5 pt-1 pb-3 type-body-s text-muted-foreground">{formatDay(fromIso(date))}. Pick a dish for each meal.</p>
        <div className="mx-5 flex max-h-[60dvh] flex-col divide-y divide-border overflow-y-auto rounded-2xl border border-border bg-card">
          {meals.map((meal) => (
            // One open at a time: the shared name closes the others.
            <details key={meal.key} name="meal" className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="type-caption font-semibold uppercase text-muted-foreground">{meal.category}</span>
                  <span className="type-body-s font-semibold">{meal.name}</span>
                </span>
                {meal.options.length > 1 ? <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" /> : <span className="type-caption text-muted-foreground">Included</span>}
              </summary>
              {meal.options.length > 1 ? (
                <fieldset disabled={saving !== null} className="flex flex-col gap-2 px-3 pb-3">
                  <legend className="sr-only">{meal.category}</legend>
                  {meal.options.map((o) => (
                    <label
                      key={o.dishId}
                      className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border p-2.5 transition-colors has-checked:border-brand has-checked:bg-tint has-focus-visible:outline-2 has-focus-visible:outline-ring"
                    >
                      <input type="radio" className="sr-only" name={meal.key} checked={o.dishId === meal.dishId} onChange={() => choose(meal.key, o.dishId)} />
                      <DishThumb name={o.name} image={o.image} className="size-12 rounded-xl" />
                      <span className={cn("min-w-0 flex-1 type-body-s font-semibold", saving === o.dishId && "opacity-50")}>{o.name}</span>
                      <DietMark veg={o.veg} />
                    </label>
                  ))}
                </fieldset>
              ) : null}
            </details>
          ))}
        </div>
        <div className="flex flex-col gap-2 px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          {error ? (
            <p role="alert" className="type-body-s text-destructive">{error}</p>
          ) : null}
          <Button type="button" className="h-12 rounded-full" onClick={onClose}>
            Done
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
