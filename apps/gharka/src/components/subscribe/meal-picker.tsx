import { cn } from "@foundry/ui/cn";
import { Photo } from "../photo";
import { RoundPicture } from "../home/parts";
import { Check } from "lucide-react";
import { useId, useRef } from "react";
import { isValidPick, type MealTime, type PickRule, pickHint, pickKey } from "../../lib/orders/meal-pick";
import { plateWidth } from "../../lib/portion-sizes/pick";
import { type Sky, skyOf } from "../../lib/subscribe/sky";

// Painted skies, so each meal time reads as its part of the day. They are pictures, not theme colours.
const SKIES: Record<Sky, { top: string; bottom: string; orb: string; word: string }> = {
  dawn: { top: "#ee9a9c", bottom: "#fde9c2", orb: "#ff9d5c", word: "Early morning" },
  morning: { top: "#8ac5ea", bottom: "#eaf6e8", orb: "#ffd84f", word: "Morning" },
  noon: { top: "#3f97d8", bottom: "#cfeafa", orb: "#ffcb1f", word: "Midday" },
  dusk: { top: "#62549c", bottom: "#f9b473", orb: "#ffb347", word: "Evening" },
  night: { top: "#0d1530", bottom: "#41528a", orb: "#f6f0d4", word: "Night" },
};

const STARS = [["56%", "30%", "0s"], ["70%", "14%", ".6s"], ["82%", "42%", "1.1s"], ["46%", "58%", "1.5s"]] as const;
// A slim Eid crescent: an r11 disc minus an r10 disc one and a half units to the right; its horns open to the right.
const MOON_PATH = "M19.75 7.08 A11 11 0 1 0 19.75 26.92 A10 10 0 1 1 19.75 7.08 Z";

/** The sky behind a meal card: a sun, or a slim crescent moon with stars at night. Its motion lives in styles.css (data-meal-*). */
function SkyArt({ sky }: { sky: Sky }) {
  const { orb } = SKIES[sky];
  if (sky === "night") {
    return (
      <>
        <svg data-meal-moon viewBox="0 0 34 34" className="absolute top-2 left-2 size-8.5">
          <path d={MOON_PATH} fill={orb} transform="translate(3 0) rotate(-40 12 17)" />
        </svg>
        {STARS.map(([left, top, delay]) => (
          <i key={left} data-meal-star className="absolute block size-[3px] rounded-full bg-white" style={{ left, top, animationDelay: delay }} />
        ))}
      </>
    );
  }
  return (
    <>
      <i data-meal-orb className="absolute top-3 left-3 block size-6.5 rounded-full" style={{ background: orb, boxShadow: `0 0 16px 6px ${orb}99` }} />
      {sky === "morning" && <i data-meal-cloud className="absolute top-8.5 -left-10 block h-2 w-8.5 rounded-full bg-white/70 blur-[1.5px]" />}
    </>
  );
}

// A meal that cannot come off says so: the card shakes and rings red, the rule under the list turns red, the phone buzzes.
function refuse(row: Element | null, hint: Element | null) {
  navigator.vibrate?.([40, 60, 40]); // iOS Safari has no vibrate
  const ring = { boxShadow: "0 0 0 2px var(--destructive)" };
  row?.animate([{ ...ring, offset: 0.15 }, { ...ring, offset: 0.7 }], 700);
  hint?.animate([{ color: "var(--destructive)", offset: 0.15 }, { color: "var(--destructive)", offset: 0.7 }], 1200);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  row?.animate({ translate: ["0", "-6px", "6px", "-4px", "4px", "0"] }, 400);
}

/** One sky card per meal time, in order. The whole card is the tap target. */
export function MealToggles({ times, rule, value, onChange }: { times: MealTime[]; rule: PickRule; value: string; onChange: (meals: string) => void }) {
  const hint = useId();
  const hintRef = useRef<HTMLParagraphElement>(null);
  const picked = value.split(",");
  const skies = times.map((_, i) => skyOf(times, i));
  const dayLine = `linear-gradient(to right, ${skies.map((sky, i) => `${SKIES[sky].top} ${((i + 0.5) / skies.length) * 100}%`).join(", ")})`;
  return (
    <div className="flex flex-col gap-2 sm:gap-3">
      <div role="group" aria-label="Meals" data-meals className="flex flex-wrap justify-center gap-4 p-1.5">
        {times.map((t, i) => {
          const on = picked.includes(t.key);
          const next = on ? picked.filter((key) => key !== t.key) : [...picked, t.key];
          const locked = !isValidPick(times, next, rule);
          const sky = skies[i]!;
          const { top, bottom, word } = SKIES[sky];
          return (
            <button
              key={t.key}
              type="button"
              aria-pressed={on}
              aria-disabled={locked || undefined}
              aria-describedby={locked ? hint : undefined}
              data-meal-card
              onClick={(e) => (locked ? refuse(e.currentTarget, hintRef.current) : onChange(pickKey(times, next)))}
              className={cn(
                "relative h-27 basis-[calc((100%-2rem-0.75rem)/3)] overflow-hidden rounded-[18px] text-left transition-[filter,scale,box-shadow] duration-300 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring motion-reduce:transition-none aria-disabled:cursor-not-allowed",
                sky === "night" ? "text-white" : "text-[#1d2b3a]",
                on ? "shadow-[0_0_0_2px_var(--brand)]" : "brightness-110 saturate-[.35]",
              )}
              style={{ backgroundImage: `linear-gradient(${top}, ${bottom})` }}
            >
              <SkyArt sky={sky} />
              <span aria-hidden data-meal-check className={cn("absolute top-2 right-2 grid size-6 place-items-center rounded-full border-2 transition-colors motion-reduce:transition-none", on ? "border-brand bg-brand text-brand-foreground" : "border-white/80 text-transparent")}>
                <Check className="size-3.5" strokeWidth={3} />
              </span>
              <span className="absolute inset-x-2 bottom-2.5 flex flex-col gap-0.5">
                <span className={cn("type-label font-semibold leading-tight max-sm:text-[13px]", sky === "night" && "[text-shadow:0_1px_6px_#0004]")}>{t.label.replace(/-/g, "\u2011")}</span>
                <span className="text-xs opacity-90">{word}</span>
              </span>
            </button>
          );
        })}
      </div>
      {times.length > 1 && (
        <div aria-hidden data-meal-day className="mt-3 flex flex-col gap-1.5 max-sm:hidden">
          <div className="relative h-2.5 rounded-full" style={{ backgroundImage: dayLine }}>
            {times.map((t, i) => picked.includes(t.key) && <span key={t.key} className="absolute -top-0.75 size-4 rounded-full border-[3px] border-brand bg-card" style={{ left: `calc(${((i + 0.5) / times.length) * 100}% - 0.5rem)` }} />)}
          </div>
          <div className="flex justify-between type-caption text-muted-foreground">
            <span>Dawn</span>
            <span>Night</span>
          </div>
        </div>
      )}
      <p id={hint} ref={hintRef} className="type-body-s text-muted-foreground sm:text-center">
        {pickHint(rule)}
      </p>
    </div>
  );
}

type PortionOption = { id: string; label: string; kcal: string; scale: number };

/** Plates that grow with the portion: the chosen one settles, the others step back. */
export function PortionPlates({ value, options, tile, picture, onChange }: { value: string; options: PortionOption[]; tile?: string; picture?: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Portion" className={cn("flex flex-wrap justify-center gap-2 sm:gap-3", options.length <= 3 && "max-sm:flex-nowrap")}>
      {options.map((o) => {
        const on = o.id === value;
        const width = plateWidth(o.scale);
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-portion
            onClick={() => onChange(o.id)}
            className={cn(
              "flex min-h-11 flex-col items-center justify-end gap-1.5 rounded-xl px-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-w-24",
              options.length <= 3 ? "max-sm:min-w-0 max-sm:flex-1 max-sm:justify-start" : "max-sm:min-w-24",
            )}
          >
            <span className="grid h-28 place-items-end max-sm:h-24 max-sm:justify-items-center">
              {tile ? (
                <Photo src={tile} alt="" width={width} height={width} style={{ width }} className={cn("aspect-square transition-[scale,opacity] duration-300 ease-(--ease-soft) motion-reduce:transition-none", on ? "opacity-100" : "scale-90 opacity-60")} />
              ) : picture ? (
                <RoundPicture src={picture} style={{ width }} className={cn("transition-[scale,opacity] duration-300 ease-(--ease-soft) motion-reduce:transition-none", on ? "opacity-100" : "scale-90 opacity-60")} />
              ) : (
                <span aria-hidden style={{ width }} className="aspect-square rounded-full bg-cream" />
              )}
            </span>
            <span className={cn("rounded-full px-3 py-1 type-label font-medium transition-colors", on ? "bg-ink text-cream" : "text-foreground")}>{o.label}</span>
            {o.kcal && <span className="type-caption text-muted-foreground">{o.kcal} kcal</span>}
          </button>
        );
      })}
    </div>
  );
}
