import { describe, expect, it } from "vitest";
import { stageCards, type StageInput } from "./stage-cards";

const base: StageInput = {
  displayStatus: "active", statusLabel: "Active", status: "active", frequencyName: "5 days",
  fullyPaused: false, notStarted: false, today: "2026-10-16", startDate: "2026-10-05", createdOn: "2026-10-01",
  meal: "Veg · Large", zoneName: "Toronto", tiffinCount: 20, complimentaryTiffins: 0, persons: 1,
  counts: { total: 20, delivered: 8, remaining: 12 }, next: { date: "2026-10-19", driver: "Raj" },
  lastTiffin: "2026-10-30", unconfirmed: { units: 0, dates: [] }, renewal: null,
  holds: { daysUsed: 2, maxDays: 5 }, money: { paid: 200, total: 200, due: 0, refunded: 0, toReview: 0 },
  cancelledOn: null, fmt: (n) => `$${n}`, day: (d) => d,
};
const labels = (i: Partial<StageInput>) => stageCards({ ...base, ...i }).map((c) => c.label);
const card = (i: Partial<StageInput>, label: string) => stageCards({ ...base, ...i }).find((c) => c.label === label);

describe("order stage cards without finance:read", () => {
  it("drops the money cards and the still-due status for a running plan", () => {
    const cards = stageCards({ ...base, money: null });
    const labels = cards.map((c) => c.label);
    expect(labels).not.toContain("Balance due");
    expect(labels).not.toContain("Paid");
    expect(JSON.stringify(cards)).not.toMatch(/paid|still due|refunded/i);
    expect(cards.find((c) => c.label === "Status")?.hint).toBe("5 days");
  });
});

describe("order stage cards", () => {
  it("every stage shows five cards", () => {
    for (const i of [{}, { notStarted: true }, { status: "pending" }, { status: "waitlisted" }, { status: "completed" },
      { status: "completed", unconfirmed: { units: 1, dates: ["2026-10-15"] } }, { status: "cancelled" }]) {
      expect(labels(i)).toHaveLength(5);
    }
  });

  it("running: tiffins left, next drop, hold days, end date", () => {
    expect(labels({})).toEqual(["Status", "Tiffins left", "Next delivery", "Hold days", "Ends"]);
    expect(card({}, "Tiffins left")?.value).toBe("12 / 20");
    expect(card({}, "Hold days")?.value).toBe("2 / 5");
  });

  it("ending within two days swaps the end date for renewal, red until booked", () => {
    expect(card({ lastTiffin: "2026-10-17" }, "Renewed")).toMatchObject({ value: "Not yet", tone: "bad" });
    expect(card({ lastTiffin: "2026-10-17", renewal: { deploymentId: "SUB-1", startDate: "2026-10-19" } }, "Renewed")).toMatchObject({ value: "Yes", tone: "ok" });
  });

  it("unpaid or not started leads with the balance and start date", () => {
    expect(labels({ status: "pending", displayStatus: "payment_review" })).toEqual(["Status", "Tiffins left", "Balance due", "Starts", "Ends"]);
    expect(card({ status: "pending", money: { paid: 0, total: 200, due: 200, refunded: 0, toReview: 0 } }, "Balance due")?.tone).toBe("bad");
    expect(card({ notStarted: true, counts: null, complimentaryTiffins: 2 }, "Tiffins left")?.value).toBe("22 / 22");
  });

  it("Tiffins left breaks down scheduled vs needing a date, and flags the gap", () => {
    const left = card({ counts: { total: 16, delivered: 14, remaining: 2, scheduled: 1, unscheduled: 1 } }, "Tiffins left");
    expect(left?.hint).toBe("14 delivered · 1 scheduled · 1 need a date");
    expect(left?.tone).toBe("bad");
  });

  it("cancelled shows what was delivered, never tiffins left", () => {
    const cards = labels({ status: "cancelled", cancelledOn: "2026-10-10" });
    expect(cards).not.toContain("Tiffins left");
    expect(card({ status: "cancelled" }, "Delivered")?.value).toBe("8 / 20");
  });

  it("finished with unconfirmed days flags them", () => {
    expect(labels({ status: "completed" })).toEqual(["Status", "Delivered", "Last tiffin", "Renewed", "Balance due"]);
    expect(card({ status: "completed", unconfirmed: { units: 2, dates: ["2026-10-14", "2026-10-15"] } }, "Not confirmed")).toMatchObject({ value: "2 / 20", tone: "bad" });
  });

  it("waitlisted shows how long it has waited", () => {
    expect(card({ status: "waitlisted", displayStatus: "waitlisted" }, "Waiting since")?.hint).toBe("15 days on the waitlist");
  });
});

describe("meal plan wording", () => {
  it("reads a running meal plan in meals", () => {
    expect(card({ unit: "meal" }, "Meals left")).toBeDefined();
    expect(labels({ unit: "meal" })).not.toContain("Tiffins left");
  });
  it("reads a finished meal plan in meals and deliveries", () => {
    expect(card({ unit: "meal", status: "completed" }, "Delivered")?.hint).toContain("meals confirmed by the driver");
    expect(card({ unit: "meal", status: "completed" }, "Last delivery")).toBeDefined();
    expect(JSON.stringify(stageCards({ ...base, unit: "meal", status: "completed", unconfirmed: { units: 1, dates: ["2026-10-15"] } }).map((c) => [c.label, c.hint]))).not.toMatch(/tiffin/i);
  });
});
