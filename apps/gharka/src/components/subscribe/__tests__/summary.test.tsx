import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DEFAULT_RULES } from "../../../lib/rules";
import { fromIso } from "../../../lib/plan-builder";
import { StartDate } from "../date-picker";
import { StepProgress } from "../step-progress";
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

test("the first month leaves out the weeks that are over, and keeps every day still open", () => {
  const html = renderToStaticMarkup(<StartDate value="2026-12-24" days={2} rules={DEFAULT_RULES} earliest={fromIso("2026-12-24")} onPick={() => {}} />);
  expect(html).not.toContain("Sunday 20 December");
  expect(html).toContain("Monday 21 December");
  expect(html).toContain("Thursday 31 December");
  const next = renderToStaticMarkup(<StartDate value="2027-02-03" days={2} rules={DEFAULT_RULES} earliest={fromIso("2026-12-24")} onPick={() => {}} />);
  expect(next).toContain("Monday 1 February");
  expect(next).toContain("Sunday 28 February");
});

test("a step past the last one ticks every stop and leaves none current", () => {
  const names = ["Plan", "Payment"];
  expect(renderToStaticMarkup(<StepProgress step={2} names={names} />)).toContain("aria-current");
  expect(renderToStaticMarkup(<StepProgress step={3} names={names} />)).not.toContain("aria-current");
});
