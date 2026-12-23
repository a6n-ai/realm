import type { PublicPlan } from "./catalog/public";
import type { PlanBadgeData } from "./catalog/plan-badge";

type Written = { id: string; name: string; blurb: string; price: number; plate: string; small: string };

export type PlanCardData = PlanBadgeData & {
  key: string;
  name: string;
  description: string | null;
  image: string | null;
  plate: string;
  small: string | null;
  fromAed: number | null;
  /** Lowest to highest daily kcal over the sizes that have recipes; null while none do. */
  kcal: [number, number] | null;
};

/** The cheapest size with every meal picked: the price the plans page and the hero line quote. */
const fullDayFrom = ({ sizes }: PublicPlan) => {
  const most = Math.max(...sizes.map((s) => s.meals.length));
  return Math.min(...sizes.filter((s) => s.meals.length === most).map((s) => s.priceAed));
};

const NO_BADGE = { tagLabel: null, tagColor: null };

/**
 * The home page's plan cards: every catalogue plan with a size to sell. A catalogue picture wins, then the
 * plate bundled for the four first plans, then `blank`. With none on sale (or the catalogue unreadable)
 * the written-in plans stay up, so the page never shows an empty row.
 */
export function planCards(rows: readonly PublicPlan[], written: readonly Written[], blank: string): PlanCardData[] {
  const on = rows.filter((p) => p.sizes.length > 0);
  if (!on.length) return written.map((w) => ({ key: w.id, name: w.name, description: w.blurb, image: null, plate: w.plate, small: w.small, fromAed: w.price, kcal: null, ...NO_BADGE }));
  return on.map((p) => {
    const own = written.find((w) => w.id === p.key);
    const kcals = p.sizes.map((s) => s.kcal).filter(([, max]) => max > 0);
    return {
      key: p.key,
      name: p.name,
      description: p.description,
      image: p.image,
      plate: own?.plate ?? blank,
      small: own?.small ?? null,
      fromAed: fullDayFrom(p),
      kcal: kcals.length ? [Math.min(...kcals.map(([min]) => min)), Math.max(...kcals.map(([, max]) => max))] : null,
      tagLabel: p.tagLabel,
      tagColor: p.tagColor,
    };
  });
}

const WORDS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** "Four plans." for the home heading. */
export function countTitle(n: number): string {
  return `${WORDS[n - 1] ?? n} plan${n === 1 ? "" : "s"}.`;
}
