import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DEFAULT_RULES } from "../../../lib/rules";
import { fromIso } from "../../../lib/plan-builder";
import { StartDate } from "../date-picker";
import { StepProgress } from "../step-progress";
import { canOpenStep } from "../../../lib/subscribe/steps";
import { priceLines, type PricedQuote, savedAed } from "../summary";

const quote = { pricePerDayAed: 90, discountAed: 0, discountLabel: null, discountPct: 0, totalAed: 270, vatBps: 0, earnCoins: 0, earnAed: 0 } as PricedQuote;

test("a price with nothing off has no lines above its total", () => {
  expect(priceLines(quote)).toEqual([]);
});

test("the price minus every saving is the server's total", () => {
  const q: PricedQuote = { ...quote, totalAed: 210.5, discountAed: 30, discountLabel: "Weekly saving", couponAed: 19.5, couponCode: "EID", coinsAed: 10 };
  expect(savedAed(q)).toBe(59.5);
  expect(priceLines(q).map((l) => [l.label, l.value])).toEqual([
    ["Price", "AED 270"],
    ["Weekly saving", "-AED 30"],
    ["Coupon EID", "-AED 19.50"],
    ["Coins", "-AED 10"],
  ]);
});

test("a month shows only the whole weeks it needs, and days before the earliest start cannot be picked", () => {
  const html = renderToStaticMarkup(<StartDate value="2026-12-24" days={2} rules={DEFAULT_RULES} earliest={fromIso("2026-12-24")} onPick={() => {}} />);
  expect(html).toMatch(/disabled=""[^>]*aria-label="Tuesday 1 December"/);
  expect(html).toMatch(/disabled=""[^>]*aria-label="Wednesday 23 December"/);
  expect(html).toContain("Monday 21 December");
  expect(html).toContain("Thursday 31 December");
  // 30 November to 3 January: the neighbours' days fill the first and last weeks, and a plan can start on them.
  expect(html.match(/aria-label="\w+ \d+ \w+/g)).toHaveLength(35);
  expect(html).not.toContain("Monday 4 January");
  expect(html).toContain("Monday 30 November");
  expect(html).toMatch(/<button type="button" aria-pressed="false" aria-label="Saturday 2 January"/);
  const next = renderToStaticMarkup(<StartDate value="2027-02-03" days={2} rules={DEFAULT_RULES} earliest={fromIso("2026-12-24")} onPick={() => {}} />);
  expect(next).toContain("Monday 1 February");
  expect(next).toContain("Sunday 28 February");
  // February 2027 is exactly four weeks; August 2027 starts on a Sunday and needs six.
  expect(next.match(/aria-label="\w+ \d+ \w+/g)).toHaveLength(28);
  const august = renderToStaticMarkup(<StartDate value="2027-08-04" days={2} rules={DEFAULT_RULES} earliest={fromIso("2026-12-24")} onPick={() => {}} />);
  expect(august.match(/aria-label="\w+ \d+ \w+/g)).toHaveLength(42);
});

test("a step past the last one ticks every stop and leaves none current", () => {
  const names = ["Plan", "Payment"];
  expect(renderToStaticMarkup(<StepProgress step={2} names={names} />)).toContain("aria-current");
  expect(renderToStaticMarkup(<StepProgress step={3} names={names} />)).not.toContain("aria-current");
});

test("only the steps that can be opened are buttons", () => {
  const html = renderToStaticMarkup(<StepProgress step={2} names={["Plan", "Meals", "Dates"]} canOpen={(n) => n === 1} onOpen={() => {}} />);
  expect(html.match(/<button/g)).toHaveLength(1);
  expect(html).toMatch(/<button[^>]*>.*Plan.*<\/button>/);
});

test("a step opens only when the customer can use it", () => {
  const open = (s: Partial<Parameters<typeof canOpenStep>[1]>) => [1, 2, 3, 4, 5, 6].filter((n) => canOpenStep(n, { step: 1, ordered: false, priced: true, signedIn: false, hasDetails: false, ...s }));
  expect(open({})).toEqual([2, 3, 4]);
  expect(open({ priced: false })).toEqual([2, 3]);
  expect(open({ step: 6, signedIn: true, hasDetails: true })).toEqual([1, 2, 3, 5]);
  expect(open({ step: 3, signedIn: true, hasDetails: true })).toEqual([1, 2, 5, 6]);
  // The delivery form saves on its own button; jumping past it would drop what was typed.
  expect(open({ step: 5, signedIn: true, hasDetails: true })).toEqual([1, 2, 3]);
  // A saved order must not be started a second time.
  expect(open({ step: 6, signedIn: true, hasDetails: true, ordered: true })).toEqual([]);
});
