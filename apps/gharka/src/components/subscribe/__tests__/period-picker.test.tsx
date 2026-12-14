import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { OrderPeriod } from "../../../lib/order-periods/period";
import { PeriodPicker, switchPeriod } from "../period-picker";

const period = (id: string, over: Partial<OrderPeriod> = {}): OrderPeriod => ({
  id, label: id, days: 1, unit: "weeks", daySets: [["mon", "tue", "wed", "thu", "fri"], ["mon", "tue", "wed", "thu", "fri", "sat"]],
  maxCount: 1, sortOrder: 0, active: true, maxPauses: null, maxPauseDaysTotal: null, maxPauseStretchDays: null, ...over,
});
const html = (p: OrderPeriod) => renderToStaticMarkup(<PeriodPicker periods={[p]} value={{ period: p.id, set: "mon,tue,wed,thu,fri", count: 1 }} onChange={() => {}} />);

test("hides the Which days section when a period has one set", () => {
  expect(html(period("a"))).toContain("Which days?");
  const one = html(period("a", { daySets: [["mon", "tue", "wed", "thu", "fri"]] }));
  expect(one).not.toContain("Which days?");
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
