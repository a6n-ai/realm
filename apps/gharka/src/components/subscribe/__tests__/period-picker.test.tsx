import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { OrderPeriod } from "../../../lib/order-periods/period";
import { fromIso } from "../../../lib/plan-builder";
import { DEFAULT_RULES } from "../../../lib/rules";
import { StartDate } from "../date-picker";
import { PeriodPicker, switchPeriod } from "../period-picker";

const period = (id: string, over: Partial<OrderPeriod> = {}): OrderPeriod => ({
  id, label: id, days: 1, unit: "weeks", daySets: [["mon", "tue", "wed", "thu", "fri"], ["mon", "tue", "wed", "thu", "fri", "sat"]],
  maxCount: 1, sortOrder: 0, active: true, maxPauses: null, maxPauseDaysTotal: null, maxPauseStretchDays: null, ...over,
});
const html = (p: OrderPeriod) => renderToStaticMarkup(<PeriodPicker periods={[p]} value={{ period: p.id, set: "mon,tue,wed,thu,fri", count: 1 }} onChange={() => {}} />);

test("hides the Which days section when a period has one set", () => {
  expect(html(period("a"))).toContain("Which days should we deliver?");
  const one = html(period("a", { daySets: [["mon", "tue", "wed", "thu", "fri"]] }));
  expect(one).not.toContain("Which days should we deliver?");
  expect(one).not.toContain(">Sat<");
});

test("shows the count stepper only above max 1", () => {
  expect(html(period("a"))).not.toContain("One more");
  expect(html(period("a", { maxCount: 4 }))).toContain("One more");
});

test("picking a period keeps a set it also offers, else takes its first set", () => {
  const periods = [period("a", { maxCount: 4 }), period("b"), period("c", { daySets: [["sun"]] })];
  const value = { period: "a", set: "mon,tue,wed,thu,fri,sat", count: 3 };
  expect(switchPeriod(periods, value, "b")).toEqual({ period: "b", set: value.set, count: 1 });
  expect(switchPeriod(periods, value, "c")).toEqual({ period: "c", set: "sun", count: 1 });
});

test("the calendar fills every delivery day, presses the first one and skips a holiday", () => {
  // Mon 14 Dec 2026, six Mon-Sat days with Wed 16 off, so the trip ends Mon 21.
  const out = renderToStaticMarkup(<StartDate value="2026-12-14" days={6} rules={{ ...DEFAULT_RULES, holidays: ["2026-12-16"] }} earliest={fromIso("2026-12-14")} onPick={() => {}} />);
  const days = [...out.matchAll(/<button[^>]*aria-label="[A-Za-z]+,? \d+ December[^"]*"[^>]*>/g)].map((m) => m[0]);
  expect(days.filter((b) => b.includes(", delivery day"))).toHaveLength(6);
  expect(days.filter((b) => b.includes('aria-pressed="true"'))).toHaveLength(1);
  const holiday = days.find((b) => b.includes(" 16 December"))!;
  expect(holiday).toContain('disabled=""');
  expect(holiday).not.toContain("delivery day");
});

test("Next Monday is offered only when the day set has Mondays", () => {
  const start = (deliveryDays: number[]) => renderToStaticMarkup(<StartDate value="2026-12-15" days={2} rules={{ ...DEFAULT_RULES, deliveryDays }} earliest={fromIso("2026-12-15")} onPick={() => {}} />);
  expect(start([1, 2])).toContain("Next Monday");
  expect(start([2, 3, 4])).not.toContain("Next Monday");
});
