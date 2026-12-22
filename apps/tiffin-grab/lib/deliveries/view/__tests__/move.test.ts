import { describe, expect, it } from "vitest";
import { moveLimitDate, moveOptions, planEndDate } from "../move";
import type { PlanContext, Trip } from "..";

const NOW = Date.parse("2026-09-21T12:00:00Z");
const ctx: PlanContext = { cutoffHour: 18, timezone: "UTC", lastDeliveryDate: "2026-10-02", deliveryWeekdays: ["mon", "wed", "fri"] };
const trip = { date: "2026-09-23", units: 1, coversDates: ["2026-09-23"] } as Trip;

describe("planEndDate", () => {
  it("is the first plan weekday after the last delivery, and always offered by moveOptions", () => {
    expect(planEndDate(ctx)).toBe("2026-10-05"); // Fri 10-02 -> Mon
    const weekly = { ...ctx, deliveryWeekdays: ["fri"] };
    expect(planEndDate(weekly)).toBe("2026-10-09");
    const o = moveOptions(trip, [], NOW, weekly, "2026-09-21");
    expect(o.find((x) => x.date === "2026-10-09")?.disabledReason).toBeUndefined();
    expect(planEndDate({ ...ctx, lastDeliveryDate: null })).toBeNull();
  });
});

describe("moveOptions default horizon", () => {
  it("without an explicit horizon, offers up to the move window past the plan's last delivery", () => {
    const c = { ...ctx, lastDeliveryDate: "2026-10-02" }; // Fri, 11 days after today (2026-09-21)
    expect(moveOptions(trip, [], NOW, { ...c, moveWindowDays: 7 }, "2026-09-21").at(-1)!.date).toBe("2026-10-09");
    expect(moveOptions(trip, [], NOW, c, "2026-09-21").at(-1)!.date).toBe("2026-11-01"); // the default window is 30 days
    expect(moveOptions(trip, [], NOW, { ...c, moveWindowDays: 14 }, "2026-09-21").at(-1)!.date).toBe("2026-10-16");
  });
  it("offers exactly the days the server's limit allows", () => {
    const c = { ...ctx, lastDeliveryDate: "2026-10-02", moveWindowDays: 10 };
    const last = moveOptions(trip, [], NOW, c, "2026-09-21").at(-1)!.date;
    expect(last <= moveLimitDate(c, trip.date, "2026-09-21")).toBe(true);
    expect(moveLimitDate(c, trip.date, "2026-09-21")).toBe("2026-10-12");
    expect(last).toBe("2026-10-12");
  });
  it("falls back to 28 days for a plan with no known end", () => {
    const c = { ...ctx, lastDeliveryDate: null };
    const o = moveOptions(trip, [], NOW, c, "2026-09-21");
    expect(o).toHaveLength(28);
  });
  it("a not-yet-started plan offers dates from its own start date, not today", () => {
    const c = { ...ctx, startDate: "2026-09-28", lastDeliveryDate: "2026-10-02" };
    const o = moveOptions(trip, [], NOW, c, "2026-09-21");
    expect(o[0]!.date).toBe("2026-09-28");
    expect(o.some((x) => x.date < "2026-09-28")).toBe(false);
  });
  it("an already-started plan (start in the past) still starts from today", () => {
    const c = { ...ctx, startDate: "2026-09-01", lastDeliveryDate: "2026-10-02" };
    const o = moveOptions(trip, [], NOW, c, "2026-09-21");
    expect(o[0]!.date).toBe("2026-09-21");
  });
});

describe("moveLimitDate", () => {
  const c = { lastDeliveryDate: "2026-10-02", priorDeliveryDate: "2026-09-30", moveWindowDays: 7, deliveryWeekdays: ["mon", "wed", "fri"] };
  it("counts the window from the last delivery", () => {
    expect(moveLimitDate(c, "2026-09-28", "2026-09-21")).toBe("2026-10-09");
  });
  it("counts from the delivery before it when the last trip is the one moving, so moving it on again cannot creep", () => {
    expect(moveLimitDate(c, "2026-10-02", "2026-09-21")).toBe("2026-10-07");
    // the plan's end day stays reachable even when the window is shorter than the gap
    expect(moveLimitDate({ ...c, priorDeliveryDate: "2026-09-18" }, "2026-10-02", "2026-09-21")).toBe("2026-10-05");
  });
  it("falls back to today when no other delivery is left, and to 28 days when the plan has no end", () => {
    expect(moveLimitDate({ ...c, priorDeliveryDate: null }, "2026-10-02", "2026-09-21")).toBe("2026-10-05");
    expect(moveLimitDate({ ...c, lastDeliveryDate: null }, "2026-09-23", "2026-09-21")).toBe("2026-10-18");
  });
});

describe("moveOptions", () => {
  it("offers plan weekdays only, flags source, closed, not-going-out and merge days", () => {
    const o = moveOptions(trip, [
      { date: "2026-09-25", status: "scheduled", units: 3, covers: ["2026-09-24", "2026-09-25"] },
      { date: "2026-09-28", status: "skipped" },
    ], NOW, ctx, "2026-09-21");
    const at = (d: string) => o.find((x) => x.date === d)!;
    expect(at("2026-09-21").disabledReason).toMatch(/closed/);
    expect(at("2026-09-23").disabledReason).toMatch(/moving from/);
    expect(at("2026-09-25")).toMatchObject({ disabledReason: undefined, merge: { units: 4, covers: ["2026-09-24", "2026-09-25"] } });
    expect(at("2026-09-28").disabledReason).toMatch(/isn't going out/);
  });
  it("eat-day picks snap to the carrying trip: weekends ride Friday, off-pattern days the earlier trip", () => {
    const o = moveOptions({ ...trip, status: "upcoming" } as Trip, [{ date: "2026-09-25", status: "scheduled", units: 1, covers: ["2026-09-25"] }], NOW, ctx, "2026-09-24", 5);
    const sat = o.find((x) => x.date === "2026-09-26")!;
    expect(sat).toMatchObject({ carriedOn: "2026-09-25", disabledReason: undefined });
    expect(sat.merge!.covers).toEqual(["2026-09-25", "2026-09-26"]);
    expect(o.find((x) => x.date === "2026-09-24")).toMatchObject({ carriedOn: "2026-09-23", disabledReason: expect.stringMatching(/closed/) });
    expect(o.find((x) => x.date === "2026-09-27")!.carriedOn).toBe("2026-09-25");
  });
  it("same truck: Wed's tiffin can become Thu's on the Wed delivery, units unchanged; not on a failed one", () => {
    const up = { ...trip, status: "upcoming" } as Trip;
    const thu = moveOptions(up, [], NOW, ctx, "2026-09-21", 4).find((x) => x.date === "2026-09-24")!;
    expect(thu).toMatchObject({ carriedOn: "2026-09-23", disabledReason: undefined, merge: { units: 1, covers: ["2026-09-24"] } });
    const failed = moveOptions({ ...trip, status: "failed" } as Trip, [], NOW, ctx, "2026-09-21", 4).find((x) => x.date === "2026-09-24")!;
    expect(failed.disabledReason).toMatch(/isn't going out/);
  });
  it("no per-day cap: a day may take a third tiffin as long as the delivery stays at 3", () => {
    const days = [{ date: "2026-09-25", status: "scheduled" as const, units: 2, covers: ["2026-09-25"], extras: ["2026-09-25"] }];
    const o = moveOptions({ ...trip, status: "upcoming", coversDates: ["2026-09-23", "2026-09-24"], units: 2 } as Trip, days, NOW, ctx, "2026-09-21", 5);
    expect(o.find((x) => x.date === "2026-09-25")).toMatchObject({ disabledReason: undefined, merge: { units: 3, covers: ["2026-09-25"] } });
  });
  it("a day emptied by moves is open again, not a held trip", () => {
    const o = moveOptions({ ...trip, status: "upcoming" } as Trip, [{ date: "2026-09-25", status: "skipped", emptied: true }], NOW, ctx, "2026-09-21", 5);
    expect(o.find((x) => x.date === "2026-09-25")).toMatchObject({ disabledReason: undefined, merge: null });
  });
  it("blocks a move onto a delivery already carrying 3 tiffins, including days it carries", () => {
    const days = [{ date: "2026-09-23", status: "scheduled" as const, units: 3, covers: ["2026-09-23", "2026-09-24"], extras: ["2026-09-23"] }];
    const o = moveOptions({ ...trip, date: "2026-09-25", coversDates: ["2026-09-25"] } as Trip, days, NOW, ctx, "2026-09-22", 4);
    expect(o.find((x) => x.date === "2026-09-23")!.disabledReason).toMatch(/at most/);
    expect(o.find((x) => x.date === "2026-09-24")!.disabledReason).toMatch(/at most/);
  });
  it("splits Friday lead day (1 tiffin) when frequencyKey is 5_day", () => {
    const friTrip = { date: "2026-09-25", units: 3, coversDates: ["2026-09-25", "2026-09-26", "2026-09-27"] } as Trip;
    const ctx5Day: PlanContext = { ...ctx, deliveryWeekdays: ["mon", "tue", "wed", "thu", "fri"] };
    const monTarget = { date: "2026-09-28", status: "scheduled" as const, units: 1, covers: ["2026-09-28"] };
    const o = moveOptions(friTrip, [monTarget], NOW, ctx5Day, "2026-09-22", 10, "2026-09-25");
    const mon = o.find((x) => x.date === "2026-09-28")!;
    expect(mon.disabledReason).toBeUndefined();
    // Monday (1 unit) + split Friday (1 unit) = 2 units (not 1 + 3 = 4)
    expect(mon.merge).toEqual({ units: 2, covers: ["2026-09-28"] }); // Fri's tiffin becomes a second Monday tiffin
  });
  it("splits Friday lead day (1 tiffin) on mwf, so it does not drag Sat and Sun along", () => {
    const friTrip = { date: "2026-09-25", units: 3, coversDates: ["2026-09-25", "2026-09-26", "2026-09-27"] } as Trip;
    const ctxMwf: PlanContext = { ...ctx, deliveryWeekdays: ["mon", "wed", "fri"] };
    const monTarget = { date: "2026-09-28", status: "scheduled" as const, units: 1, covers: ["2026-09-28"] };
    const o = moveOptions(friTrip, [monTarget], NOW, ctxMwf, "2026-09-22", 10, "2026-09-25");
    const mon = o.find((x) => x.date === "2026-09-28")!;
    expect(mon.disabledReason).toBeUndefined();
    // Monday (1 unit) + Friday only (1 unit) = 2, not the whole Fri+Sat+Sun bundle
    expect(mon.merge).toEqual({ units: 2, covers: ["2026-09-28"] }); // Fri's tiffin becomes a second Monday tiffin
  });
  it("splits Saturday off Friday (1 tiffin) even on mwf", () => {
    const friTrip = { date: "2026-09-25", units: 3, coversDates: ["2026-09-25", "2026-09-26", "2026-09-27"] } as Trip;
    const ctxMwf: PlanContext = { ...ctx, deliveryWeekdays: ["mon", "wed", "fri"] };
    const monTarget = { date: "2026-09-28", status: "scheduled" as const, units: 1, covers: ["2026-09-28"] };
    const o = moveOptions(friTrip, [monTarget], NOW, ctxMwf, "2026-09-22", 10, "2026-09-26");
    const mon = o.find((x) => x.date === "2026-09-28")!;
    expect(mon.disabledReason).toBeUndefined();
    // Monday (1 unit) + split Saturday (1 unit) = 2 units
    expect(mon.merge).toEqual({ units: 2, covers: ["2026-09-28"] });
  });
});

describe("moveOptions weekend dish", () => {
  it("disables Sat/Sun only when the meal has no weekend dish", () => {
    const at = (c: PlanContext, d: string) => moveOptions(trip, [], NOW, c, "2026-09-21").find((x) => x.date === d)!;
    expect(at({ ...ctx, servesWeekends: false }, "2026-09-26").disabledReason).toMatch(/no weekend dish/);
    expect(at({ ...ctx, servesWeekends: false }, "2026-09-27").disabledReason).toMatch(/no weekend dish/);
    expect(at({ ...ctx, servesWeekends: false }, "2026-09-25").disabledReason).toBeUndefined();
    expect(at(ctx, "2026-09-26").disabledReason).toBeUndefined();
  });
});

describe("moveOptions meal days", () => {
  it("disables days outside the meal size's allowed days (2026-09-22 Tue, 09-24 Thu)", () => {
    const c = { ...ctx, mealDays: ["mon", "wed", "fri"] as PlanContext["mealDays"] };
    const at = (d: string) => moveOptions(trip, [], NOW, c, "2026-09-21").find((x) => x.date === d)!;
    expect(at("2026-09-22").disabledReason).toBe("This meal is only made on Mon, Wed and Fri.");
    expect(at("2026-09-24").disabledReason).toBe("This meal is only made on Mon, Wed and Fri.");
    expect(at("2026-09-25").disabledReason).toBeUndefined();
  });
});

describe("moveOptions other plan days", () => {
  it("greys out a day the renewal already delivers on, and the weekend that would ride it", () => {
    const c = { ...ctx, otherPlanDays: { "2026-09-25": "renewal" } };
    const o = moveOptions(trip, [], NOW, c, "2026-09-21", 7);
    const at = (d: string) => o.find((x) => x.date === d)!;
    expect(at("2026-09-25").disabledReason).toBe("Your renewal already delivers on Fri, Sep 25. Pick another day.");
    expect(at("2026-09-26").disabledReason).toMatch(/renewal/);
    expect(at("2026-09-21").disabledReason).not.toMatch(/renewal/);
  });
});

describe("moveOptions on a meal plan", () => {
  // 2026-09-27 is a Sunday.
  const meals: PlanContext = { cutoffHour: 18, timezone: "UTC", lastDeliveryDate: "2026-10-11", deliveryWeekdays: ["wed", "sun"], quantity: { weeklyUnits: 7, maxWeeks: 2 } };
  const sunday = { date: "2026-09-27", units: 4, coversDates: ["2026-09-27"], status: "upcoming" } as Trip;
  const options = (days: Parameters<typeof moveOptions>[1] = [], ctx: PlanContext = meals) => moveOptions(sunday, days, NOW, ctx, "2026-09-21");
  const at = (o: ReturnType<typeof moveOptions>, date: string) => o.find((x) => x.date === date)!;

  it("offers delivery weekdays only", () => {
    expect([...new Set(options().map((o) => new Date(`${o.date}T00:00:00Z`).getUTCDay()))].sort()).toEqual([0, 3]);
  });
  it("offers a Sunday even when the meal serves no weekend dish", () => {
    expect(at(options([], { ...meals, servesWeekends: false }), "2026-10-04").disabledReason).toBeUndefined();
  });
  it("combines onto a scheduled delivery", () => {
    const o = options([{ date: "2026-09-30", status: "scheduled", units: 3, covers: ["2026-09-30"] }]);
    expect(at(o, "2026-09-30")).toMatchObject({ disabledReason: undefined, merge: { units: 7, covers: ["2026-09-30"] } });
  });
  it("refuses a third week on one delivery", () => {
    const o = options([{ date: "2026-09-30", status: "scheduled", units: 11, covers: ["2026-09-30"] }]);
    expect(at(o, "2026-09-30").disabledReason).toBe("A delivery can hold at most 2 weeks of meals");
  });
  it("combines two weekly Sunday drops", () => {
    const o = options([{ date: "2026-10-04", status: "scheduled", units: 7, covers: ["2026-10-04"] }], { ...meals, deliveryWeekdays: ["sun"] });
    expect(at(o, "2026-10-04")).toMatchObject({ disabledReason: undefined, merge: { units: 11 } });
  });
});
