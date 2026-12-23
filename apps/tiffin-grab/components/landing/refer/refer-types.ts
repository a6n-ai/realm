export type ReferExtras = {
  fromRate: string | null;
  day: { label: string; today: boolean; tiers: { row: string; dishes: string[] }[] } | null;
  promo: string | null;
};

export const NO_EXTRAS: ReferExtras = { fromRate: null, day: null, promo: null };
