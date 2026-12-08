import { Check } from "lucide-react";

/** The Health form's soft look, shared by its screens. */

export const SOFT = "border border-foreground/10 bg-card shadow-[0_1px_2px_oklch(27%_0.08_352/0.08),0_8px_22px_-14px_oklch(27%_0.08_352/0.35)]";

export const PRESS = "[touch-action:manipulation] transition-transform duration-150 ease-soft active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100";

// Decorative only: chicken, fish and shrimp, never beef or steak.
export const PLATES = [
  "chicken-shawarma-bowl",
  "mediterranean-salmon",
  "korean-chili-chicken",
  "chipotle-shrimp-power-bowl",
  "tuscan-gnocchi-shrimp",
  "chicken-souvlaki-bowl",
  "tuscan-salmon-pasta",
  "truffle-mushroom-orzo-garlic-shrimp",
].map((slug) => `/landing/health/${slug}.webp`);

export const plate = (i: number) => PLATES[i % PLATES.length]!;

/** The tick on a picked card, so a pick reads without an outline. Its card is `group relative`. */
export function Picked() {
  return (
    <span aria-hidden className="absolute -top-1.5 -right-1.5 hidden size-6 place-items-center rounded-full bg-primary text-primary-foreground group-aria-checked:grid">
      <Check className="size-3.5" strokeWidth={3} />
    </span>
  );
}

export function StepTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-5">
      <h2 className="text-large-title leading-[1.04] font-extrabold tracking-[-0.03em] text-balance">{title}</h2>
      {sub ? <p className="mt-1 text-headline font-medium text-(--primary-text)">{sub}</p> : null}
    </div>
  );
}
