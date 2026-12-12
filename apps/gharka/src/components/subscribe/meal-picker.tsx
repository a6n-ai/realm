import { cn } from "@foundry/ui/cn";
import { Cookie, Moon, Sun, Sunrise, Utensils } from "lucide-react";
import { useId } from "react";
import { isValidPick, type MealTime, pickKey } from "../../lib/orders/meal-pick";
import type { PortionId } from "../../lib/plan-builder";

const ICONS: Record<string, typeof Sun> = { sunrise: Sunrise, cookie: Cookie, sun: Sun, moon: Moon };

/** One toggle per meal time, in day order. A toggle that would leave an invalid pick stays focusable but does nothing. */
export function MealToggles({ times, value, onChange }: { times: MealTime[]; value: string; onChange: (meals: string) => void }) {
  const hint = useId();
  const picked = value.split(",");
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Meals" className="flex flex-wrap justify-center gap-y-3 rounded-[1.25rem] bg-linear-to-r from-cream to-ink/15 px-1 py-4">
        {times.map((t) => {
          const on = picked.includes(t.key);
          const next = on ? picked.filter((key) => key !== t.key) : [...picked, t.key];
          const locked = !isValidPick(times, next);
          const Icon = ICONS[t.icon ?? ""] ?? Utensils;
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={on}
              aria-disabled={locked || undefined}
              aria-describedby={locked ? hint : undefined}
              onClick={() => !locked && onChange(pickKey(times, next))}
              className="flex w-24 flex-col items-center gap-2 rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:cursor-not-allowed"
            >
              <span
                className={cn(
                  "grid size-11 place-items-center rounded-full border transition-[scale,opacity,background-color,color] duration-400 ease-(--ease-soft) motion-reduce:transition-none",
                  on ? "scale-100 border-ink bg-ink text-cream" : "scale-90 border-dashed border-ink/40 text-ink opacity-60",
                  locked && "opacity-45",
                )}
              >
                <Icon aria-hidden className="size-5" />
              </span>
              <span className={cn("type-caption", on ? "font-medium text-foreground" : "text-muted-foreground")}>{t.label}</span>
            </button>
          );
        })}
      </div>
      <p id={hint} className="text-center type-body-s text-muted-foreground">
        Pick at least 2 meals, with lunch or dinner
      </p>
    </div>
  );
}

const PLATE_PX = [64, 80, 96] as const;

type PortionOption = { id: PortionId; label: string; kcal: string; available: boolean };

/** Three plates that grow with the portion: the chosen one settles, the others step back. */
export function PortionPlates({ value, options, tile, onChange }: { value: PortionId; options: PortionOption[]; tile?: string; onChange: (id: PortionId) => void }) {
  return (
    <div role="radiogroup" aria-label="Portion" className="grid grid-cols-3 gap-2 sm:gap-3">
      {options.map((o, i) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!o.available}
            data-portion
            onClick={() => onChange(o.id)}
            className={cn(
              "flex min-h-11 flex-col items-center justify-end gap-1.5 rounded-xl px-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45",
            )}
          >
            <span className="grid h-24 place-items-end">
              {tile ? (
                <img src={tile} alt="" width={PLATE_PX[i]} height={PLATE_PX[i]} style={{ width: PLATE_PX[i] }} className={cn("aspect-square transition-[scale,opacity] duration-300 ease-(--ease-soft) motion-reduce:transition-none", on ? "opacity-100" : "scale-90 opacity-60")} />
              ) : (
                <span aria-hidden style={{ width: PLATE_PX[i] }} className="aspect-square rounded-full bg-cream" />
              )}
            </span>
            <span className={cn("rounded-full px-3 py-1 type-label font-medium transition-colors", on ? "bg-ink text-cream" : "text-foreground")}>{o.label}</span>
            <span className="type-caption text-muted-foreground">{o.kcal} kcal</span>
          </button>
        );
      })}
    </div>
  );
}
