export type WaterfallBar = {
  label: string;
  value: number;
  /** Bar colour (a CSS colour or var); default: chart-2 for the start, good/bad by sign for steps. */
  fill?: string;
  /** A subtotal: drawn from zero to `value`, and the running total continues from it. */
  total?: boolean;
};
export type WaterfallData = {
  start: WaterfallBar;
  steps: WaterfallBar[];
  end: WaterfallBar;
};
