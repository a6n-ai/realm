import { coinsText } from "../coins/offer-text";
import { formatAed } from "../plan-builder";
import { vatText } from "../vat";
import type { Quote } from "./public";

export type BarInput = {
  step: number;
  /** The lowest price a day among the sizes on sale. */
  fromAed: number;
  planName: string;
  sizeName: string;
  mealNames: string[];
  /** The offer's price a day for the picked plan, size and meals; a custom period's card price while its dates are open. */
  dayAed: number;
  /** False while custom dates are still being picked. */
  sold: boolean;
  days: number;
  length: string;
  first: string | null;
  quote: Quote | null | undefined;
};

export type BarLines = { what: string; /** null: show the animated total. */ big: string | null; sub: string; rows: [string, string][] };

/** What the bottom bar says up to the current step. Every number is the server's: the offer's price or the quote. */
export function barLines(i: BarInput): BarLines {
  const meals = `${i.mealNames.length} meals`;
  if (i.step <= 1) return { what: "Choose a plan to see prices", big: `From ${formatAed(i.fromAed)}`, sub: "a day", rows: [] };
  const rows: [string, string][] = [["Plan", i.planName], ["Size", i.sizeName], ["Meals", i.mealNames.join(", ")]];
  const what = `${i.planName} · ${i.sizeName} · ${meals}`;
  if (i.step === 2) return { what, big: formatAed(i.dayAed), sub: "a day · choose how long next", rows };
  rows.push(["Period", i.sold ? i.length : "Pick your first and last day"], ["First meal", i.first ?? "Not picked"]);
  if (i.quote && i.quote.discountAed > 0) rows.push([i.quote.discountLabel ?? "Discount", `-${formatAed(i.quote.discountAed)}`]);
  const vat = i.quote?.vatBps ? vatText(i.quote.totalAed, i.quote.vatBps) : null;
  if (vat) rows.push(["VAT", vat]);
  if (i.quote && i.quote.earnCoins > 0) rows.push(["Earns", `${coinsText(i.quote.earnCoins)} (${formatAed(i.quote.earnAed)}) once it is paid`]);
  if (!i.sold) return { what, big: formatAed(i.dayAed), sub: "a day · pick your first and last day", rows };
  const sub = i.quote ? `${formatAed(Math.round((i.quote.totalAed / i.days) * 100) / 100)} a day × ${i.days} days` : i.quote === null ? "Not sold, try other choices" : "Updating the price";
  return { what, big: null, sub, rows };
}
