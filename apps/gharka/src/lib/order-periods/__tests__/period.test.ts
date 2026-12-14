import { describe, expect, it } from "vitest";
import type { WeekdayCode } from "../../rules";
import { daySetLabel, defaultPick, deliveryDayCount, lengthLabel, resolvePick, setKey, type OrderPeriod } from "../period";

const MON_FRI: WeekdayCode[] = ["mon", "tue", "wed", "thu", "fri"];
const MON_SAT: WeekdayCode[] = [...MON_FRI, "sat"];
const ALL: WeekdayCode[] = [...MON_SAT, "sun"];
const period = (over: Partial<OrderPeriod> & { id: string }): OrderPeriod => ({
  label: over.id, days: 1, unit: "weeks", daySets: [MON_FRI], maxCount: 4, sortOrder: 0, active: true,
  maxPauses: null, maxPauseDaysTotal: null, maxPauseStretchDays: null, ...over,
});

describe("period math", () => {
  it("weeks multiply by the set's days and the count", () => {
    expect(deliveryDayCount({ days: 4, unit: "weeks" }, MON_FRI, 2)).toBe(40);
    expect(deliveryDayCount({ days: 4, unit: "weeks" }, MON_SAT, 1)).toBe(24);
  });

  it("days ignore the set size", () => {
    expect(deliveryDayCount({ days: 3, unit: "days" }, MON_SAT, 2)).toBe(6);
  });

  it("set labels read from the weekdays", () => {
    expect(daySetLabel(MON_FRI)).toBe("Mon–Fri");
    expect(daySetLabel(MON_SAT)).toBe("Mon–Sat");
    expect(daySetLabel(ALL)).toBe("Every day");
    expect(daySetLabel(["fri", "mon"])).toBe("Mon, Fri");
  });

  it("length labels count the unit", () => {
    expect(lengthLabel({ days: 3, unit: "days" })).toBe("3 days");
    expect(lengthLabel({ days: 1, unit: "weeks" })).toBe("1 week");
    expect(lengthLabel({ days: 4, unit: "weeks" })).toBe("4 weeks");
  });

  it("setKey sorts Monday first", () => {
    expect(setKey(["sun", "mon"])).toBe("mon,sun");
  });
});

describe("picks", () => {
  const weekly = period({ id: "weekly", daySets: [MON_FRI, ["sat", "mon"]], sortOrder: 1 });

  it("resolves a valid pick to its days", () => {
    expect(resolvePick([weekly], { period: "weekly", set: "mon,sat", count: 3 })).toEqual({ period: weekly, codes: ["mon", "sat"], count: 3, days: 6 });
  });

  it("resolvePick refuses a set, count or period that is not offered", () => {
    const off = period({ id: "off", active: false });
    const long = period({ id: "long", days: 52, daySets: [ALL], maxCount: 12 });
    const set = setKey(MON_FRI);
    for (const pick of [
      { period: "nope", set, count: 1 },
      { period: "off", set, count: 1 },
      { period: "weekly", set: setKey(MON_SAT), count: 1 },
      { period: "weekly", set: "mon,mon,tue,wed,thu,fri", count: 1 },
      { period: "weekly", set, count: 0 },
      { period: "weekly", set, count: 1.5 },
      { period: "weekly", set, count: 5 },
      { period: "long", set: setKey(ALL), count: 1 },
    ]) expect(resolvePick([weekly, off, long], pick), JSON.stringify(pick)).toBeNull();
  });

  it("two periods of equal length stay apart", () => {
    const a = period({ id: "a", days: 4, daySets: [MON_FRI] });
    const b = period({ id: "b", days: 4, daySets: [MON_SAT] });
    expect(resolvePick([a, b], { period: "a", set: setKey(MON_FRI), count: 1 })?.days).toBe(20);
    expect(resolvePick([a, b], { period: "b", set: setKey(MON_SAT), count: 1 })?.days).toBe(24);
    expect(resolvePick([a, b], { period: "a", set: setKey(MON_SAT), count: 1 })).toBeNull();
  });

  it("defaultPick keeps valid parts and falls back to the first active period by sort order", () => {
    const off = period({ id: "off", active: false, sortOrder: -1 });
    const monthly = period({ id: "monthly", daySets: [MON_SAT, ALL], maxCount: 6, sortOrder: 2 });
    const list = [monthly, off, weekly];
    expect(defaultPick(list, {})).toEqual({ period: "weekly", set: setKey(MON_FRI), count: 1 });
    expect(defaultPick(list, { period: "off", count: 2 })).toEqual({ period: "weekly", set: setKey(MON_FRI), count: 2 });
    expect(defaultPick(list, { period: "monthly", set: setKey(ALL), count: 9 })).toEqual({ period: "monthly", set: setKey(ALL), count: 1 });
    expect(defaultPick([off], {})).toBeNull();
  });
});
