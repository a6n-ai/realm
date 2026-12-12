import { cn } from "@foundry/ui/cn";
import { Cookie, Moon, Sun, Sunrise } from "lucide-react";
import type { MealsId, PortionId } from "../../lib/plan-builder";
import { Counter } from "./counter";

const SLOTS = [
  { id: "b", label: "Breakfast", Icon: Sunrise },
  { id: "s1", label: "Snack", Icon: Cookie },
  { id: "l", label: "Lunch", Icon: Sun },
  { id: "s2", label: "Snack", Icon: Cookie },
  { id: "d", label: "Dinner", Icon: Moon },
] as const;

/** Two to five meals: each count is exactly one plan on sale, so a count says everything. */
const DAYS: { id: MealsId; meals: number; slots: readonly string[]; text: string }[] = [
  { id: "ld", meals: 2, slots: ["l", "d"], text: "Lunch and dinner" },
  { id: "bld", meals: 3, slots: ["b", "l", "d"], text: "Breakfast, lunch and dinner" },
  { id: "ld-snacks", meals: 4, slots: ["s1", "l", "s2", "d"], text: "Lunch, dinner and two snacks" },
  { id: "full", meals: 5, slots: ["b", "s1", "l", "s2", "d"], text: "Breakfast, lunch, dinner and two snacks" },
];

type DayOption = { id: MealsId; available: boolean };

/** Meals a day, nudged up or down; the day below fills in or thins out with it. */
export function DayDial({ value, options, onChange }: { value: MealsId; options: DayOption[]; onChange: (id: MealsId) => void }) {
  const at = Math.max(0, DAYS.findIndex((d) => d.id === value));
  const day = DAYS[at];
  const sold = (d: (typeof DAYS)[number]) => options.find((o) => o.id === d.id)?.available;
  const less = DAYS.slice(0, at).reverse().find(sold);
  const more = DAYS.slice(at + 1).find(sold);
  return (
    <Counter name="Meals" value={day.meals} unit="meals a day" onLess={less && (() => onChange(less.id))} onMore={more && (() => onChange(more.id))}>
      <ol aria-hidden className="grid grid-cols-5 rounded-[1.25rem] bg-linear-to-r from-cream to-ink/15 px-1 py-4">
        {SLOTS.map(({ id, label, Icon }, i) => {
          const on = day.slots.includes(id);
          return (
            <li key={id} className="flex flex-col items-center gap-2">
              <span
                style={{ transitionDelay: `${i * 40}ms` }}
                className={cn(
                  "grid size-11 place-items-center rounded-full border transition-[scale,opacity,background-color,color] duration-400 ease-(--ease-soft) motion-reduce:transition-none",
                  on ? "scale-100 border-ink bg-ink text-cream" : "scale-75 border-dashed border-ink/40 text-ink opacity-45",
                )}
              >
                <Icon className="size-5" />
              </span>
              <span className={cn("type-caption", on ? "font-medium text-foreground" : "text-muted-foreground")}>{label}</span>
            </li>
          );
        })}
      </ol>
      <p className="text-center type-label font-medium">{day.text}</p>
    </Counter>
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
