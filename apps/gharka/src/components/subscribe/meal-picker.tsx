import { cn } from "@foundry/ui/cn";
import { Photo } from "../photo";
import { Check, Cookie, Moon, Sun, Sunrise, Utensils } from "lucide-react";
import { type CSSProperties, useId, useRef } from "react";
import { isValidPick, type MealTime, pickHint, pickKey } from "../../lib/orders/meal-pick";
import type { PortionId } from "../../lib/plan-builder";
import { type Sky, skyOf } from "../../lib/subscribe/sky";

const ICONS: Record<string, typeof Sun> = { sunrise: Sunrise, cookie: Cookie, sun: Sun, moon: Moon };

// Painted skies, so each part of the card reads as its time of day. They are pictures, not theme colours.
const SKIES: Record<Sky, { top: string; bottom: string; at: string; orb: string }> = {
  dawn: { top: "#ee9a9c", bottom: "#fde9c2", at: "top-16", orb: "size-6 bg-[#ff9d5c] shadow-[0_0_18px_8px_#ffd29a]" },
  morning: { top: "#8ac5ea", bottom: "#eaf6e8", at: "top-7", orb: "size-6 bg-[#ffd84f] shadow-[0_0_16px_7px_#fff1b3]" },
  noon: { top: "#3f97d8", bottom: "#cfeafa", at: "top-3", orb: "size-8 bg-[#ffcb1f] shadow-[0_0_22px_11px_#fff0a0]" },
  dusk: { top: "#62549c", bottom: "#f9b473", at: "top-16", orb: "size-6 bg-[#ffb347] shadow-[0_0_18px_8px_#ff9466]" },
  night: { top: "#0d1530", bottom: "#41528a", at: "top-4", orb: "size-7 shadow-[inset_-7px_5px_0_0_#f6f0d4]" },
};
const STARS = "bg-[radial-gradient(circle_at_18%_12%,#fff_1px,transparent_1.6px),radial-gradient(circle_at_70%_8%,#fff_0.8px,transparent_1.4px),radial-gradient(circle_at_84%_30%,#fff_1px,transparent_1.6px),radial-gradient(circle_at_30%_34%,#fff_0.8px,transparent_1.4px),radial-gradient(circle_at_56%_44%,#fff_1px,transparent_1.6px)]";

/** One card for the whole day: the sky behind is built from the meal times, and a picked one brings out its sun or moon. */
// A meal that cannot come off says so: the chip turns red and shakes, the rule under the card turns red, the phone buzzes.
function refuse(chip: Element | null, hint: Element | null) {
  navigator.vibrate?.([40, 60, 40]); // iOS Safari has no vibrate
  const red = { backgroundColor: "var(--destructive)", borderColor: "var(--destructive)", color: "var(--destructive-foreground)" };
  chip?.animate([{ ...red, offset: 0.15 }, { ...red, offset: 0.7 }], 700);
  hint?.animate([{ color: "var(--destructive)", offset: 0.15 }, { color: "var(--destructive)", offset: 0.7 }], 1200);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  chip?.animate({ translate: ["0", "-6px", "6px", "-4px", "4px", "0"] }, 400);
}

export function MealToggles({ times, value, onChange }: { times: MealTime[]; value: string; onChange: (meals: string) => void }) {
  const hint = useId();
  const hintRef = useRef<HTMLParagraphElement>(null);
  const picked = value.split(",");
  const skies = times.map((_, i) => skyOf(times, i));
  const across = (edge: "top" | "bottom") => `linear-gradient(to right, ${skies.map((sky, i) => `${SKIES[sky][edge]} ${((i + 0.5) / skies.length) * 100}%`).join(", ")})`;
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-3xl">
        <div role="group" aria-label="Meals" data-meals className="relative isolate flex min-w-fit overflow-hidden rounded-3xl">
          <span aria-hidden data-meal-sky className="absolute inset-0 -z-30" style={{ backgroundImage: across("top") }} />
          <span aria-hidden data-meal-sky className="absolute inset-0 -z-30 [mask-image:linear-gradient(to_bottom,transparent,black_65%)]" style={{ backgroundImage: across("bottom") }} />
          <span aria-hidden data-meal-cloud className="absolute left-[24%] top-6 -z-20 h-2.5 w-12 rounded-full bg-white/65 blur-[2px]" />
          <span aria-hidden data-meal-cloud className="absolute left-[60%] top-14 -z-20 h-2 w-9 rounded-full bg-white/50 blur-[2px]" />
          {/* One stretch of ground under the whole day. */}
          <span aria-hidden data-meal-ground className="absolute -inset-x-10 top-28 -z-10 h-44 rounded-[50%] bg-linear-to-r from-veg to-ink" />
          {times.map((t, i) => {
            const on = picked.includes(t.key);
            const next = on ? picked.filter((key) => key !== t.key) : [...picked, t.key];
            const locked = !isValidPick(times, next);
            const Icon = ICONS[t.icon ?? ""] ?? Utensils;
            const sky = skies[i]!;
            return (
              <button
                key={t.key}
                type="button"
                aria-pressed={on}
                aria-disabled={locked || undefined}
                aria-describedby={locked ? hint : undefined}
                onClick={(e) => (locked ? refuse(e.currentTarget.querySelector("[data-meal-chip]"), hintRef.current) : onChange(pickKey(times, next)))}
                style={{ "--i": i } as CSSProperties}
                className="group relative flex h-48 min-w-14 flex-1 flex-col items-center gap-1.5 px-0.5 pt-24 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-cream aria-disabled:cursor-not-allowed"
              >
                {sky === "night" && <span aria-hidden data-meal-stars className={cn("absolute inset-x-0 top-0 h-24", STARS)} />}
                {/* Behind the ground, so it comes up over the hill. */}
                <span aria-hidden data-meal-slot className={cn("absolute left-1/2 -z-20", SKIES[sky].at)}>
                  <span data-meal-orb className={cn("block rounded-full", SKIES[sky].orb)} />
                </span>
                <span data-meal-chip className={cn("relative grid size-11 place-items-center rounded-full border-2", on ? "border-card bg-card text-ink" : "scale-90 border-dashed border-cream bg-ink/45 text-cream")}>
                  <Icon aria-hidden className="size-5" />
                  {on && (
                    <span aria-hidden data-meal-tick className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-ink text-cream">
                      <Check className="size-2.5" />
                    </span>
                  )}
                </span>
                <span data-meal-label className={cn("type-caption text-center leading-tight text-cream", on ? "font-semibold" : "opacity-75")}>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p id={hint} ref={hintRef} className="text-center type-body-s text-muted-foreground">
        {pickHint(times)}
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
                <Photo src={tile} alt="" width={PLATE_PX[i]} height={PLATE_PX[i]} style={{ width: PLATE_PX[i] }} className={cn("aspect-square transition-[scale,opacity] duration-300 ease-(--ease-soft) motion-reduce:transition-none", on ? "opacity-100" : "scale-90 opacity-60")} />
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
