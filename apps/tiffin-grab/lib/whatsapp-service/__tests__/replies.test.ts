import { describe, expect, it } from "vitest";
import { zonedDateIso } from "@foundry/commons";
import { toMetaMessage } from "../meta-api";
import { actionId, choiceTitle, dayLabel, limitReached, movedReply, moveQuestion, moveRefusedReply, pauseReply, readActionId, refusedReply, resumeReply, type Reply } from "../replies";

const NOW = Date.UTC(2026, 11, 28, 12);
const ORDER = "ord_01kd9x3v7h8m2n4p6q8r0s2t4v";

describe("action IDs", () => {
  it("round-trip", () => {
    for (const [action, orderId, extra] of [
      ["menu", null, ""],
      ["pause", ORDER, ""],
      ["send_code", null, ""],
      ["confirm", ORDER, "del_01kd9x:2026-12-30>2027-01-02:1"],
      ["undo", ORDER, "a ~ b ~~fw8 2026-12-30"],
      ["undo", ORDER, "2026-02-31,1969-12-31,9999-01-01"],
    ] as const) {
      expect(readActionId(actionId(action, orderId, NOW, extra))).toEqual({ action, orderId, at: NOW, extra });
    }
  });

  it("fit in 200 characters with 20 dates", () => {
    const extra = Array.from({ length: 20 }, (_, i) => new Date(NOW + i * 86_400_000).toISOString().slice(0, 10)).join(",");
    const id = actionId("undo", ORDER, NOW, extra);
    expect(id.length).toBeLessThanOrEqual(200);
    expect(readActionId(id)?.extra).toBe(extra);
  });

  it("refuse to be cut short", () => {
    expect(() => actionId("undo", ORDER, NOW, "x".repeat(200))).toThrow("200");
  });

  it("are null for junk", () => {
    const good = actionId("menu", null, NOW);
    for (const junk of ["", "junk", "menu", "tg:", "tg:fly::abc:", "tg:menu::!!:", "tg:menu::zzzzzzzzzzzzzzzzzz:", `${good}~`, `x${good}`, `${good}${"x".repeat(200)}`]) {
      expect(readActionId(junk), junk).toBeNull();
    }
  });
});

describe("dayLabel", () => {
  it("counts tomorrow in the app's timezone", () => {
    const today = zonedDateIso(Date.parse("2026-12-28T04:30:00Z"), "America/Toronto");
    expect(dayLabel("2026-12-28", today)).toBe("tomorrow, Mon 28 Dec");
    expect(dayLabel("2026-12-27", today)).toBe("today, Sun 27 Dec");
    expect(dayLabel("2027-01-01", today)).toBe("Fri 1 Jan");
  });
});

const TODAY = "2030-01-06";
const outcome = (o: Partial<Parameters<typeof pauseReply>[0]>) => {
  const all = { whole: [], movedToEnd: [], tooLate: [], stuck: [], ...o };
  return { ...all, paused: [...all.whole, ...all.movedToEnd], skipped: [...all.tooLate, ...all.stuck] };
};
const context = { orderId: ORDER, planName: null as string | null, autoMove: false, capped: false, now: NOW, today: TODAY, siteUrl: "https://example.test" };
const labels = (r: Reply) => (r.kind === "buttons" ? r.buttons.map((b) => b.label) : []);
const run = (from: string, n: number, step = 1) => Array.from({ length: n }, (_, i) => new Date(Date.parse(from) + i * step * 86_400_000).toISOString().slice(0, 10));
const LONG_PLAN = `${"x".repeat(60)} (${"y".repeat(40)}), last delivery tomorrow, Wed 30 Sep`;

describe("choiceTitle", () => {
  it("names the other days on the delivery, within 30 characters", () => {
    expect(choiceTitle(["2030-01-11"])).toBe("Fri 11 Jan");
    expect(choiceTitle(["2030-01-11", "2030-01-12"])).toBe("Fri 11 Jan (with Sat 12)");
    expect(choiceTitle(["2030-01-11", "2030-01-12", "2030-01-13"])).toBe("Fri 11 Jan (with Sat, Sun)");
    expect(choiceTitle(run("2030-01-07", 7))).toBe("Mon 7 Jan (with 6 more days)");
    for (let i = 0; i < 40; i++) for (let n = 1; n < 9; n++) expect(choiceTitle(run(run("2030-09-01", 40)[i]!, n)).length).toBeLessThanOrEqual(30);
  });
});

describe("pauseReply", () => {
  it("names the days and offers Undo for exactly them", () => {
    const r = pauseReply(outcome({ whole: ["2030-01-30", "2030-01-31", "2030-02-01"] }), context);
    expect(r.body).toBe("Paused: Wed 30, Thu 31 Jan and Fri 1 Feb.");
    expect(labels(r)).toEqual(["Undo", "Menu"]);
    expect(r.kind === "buttons" && readActionId(r.buttons[0]!.id)).toMatchObject({ action: "undo", orderId: ORDER, extra: "2030-01-30+2030-01-31+2030-02-01" });
  });

  it("keeps the four results apart, and Undo covers whole deliveries only", () => {
    const r = pauseReply(outcome({ whole: ["2030-01-08"], movedToEnd: ["2030-01-12"], tooLate: ["2030-01-07"], stuck: ["2030-01-13"] }), context);
    expect(r.body).toContain("Paused: Tue 8 Jan.");
    expect(r.body).toContain("moved to the end of your plan: Sat 12 Jan.");
    expect(r.body).toContain("Not changed: tomorrow, Mon 7 Jan (too late");
    expect(r.body).toContain("We couldn't move every tiffin for Sun 13 Jan, so at least one still comes. Check it on the website: https://example.test/me/deliveries");
    expect(r.kind === "buttons" && readActionId(r.buttons[0]!.id)?.extra).toBe("2030-01-08");
  });

  it("claims no move for days that are stuck", () => {
    const { body } = pauseReply(outcome({ stuck: ["2030-01-12", "2030-01-13"] }), context);
    expect(body).toBe("We couldn't move every tiffin for Sat 12 and Sun 13 Jan, so at least one still comes on each day. Check them on the website: https://example.test/me/deliveries");
  });

  it("has no Undo, and no word about resuming, when no whole delivery stopped", () => {
    const r = pauseReply(outcome({ movedToEnd: ["2030-01-12"] }), { ...context, autoMove: true, capped: true });
    expect(labels(r)).toEqual(["Menu"]);
    expect(r.body).toBe("Paused and moved to the end of your plan: Sat 12 Jan.");
  });

  it("adds the plan, the end-of-plan and the counted-pause lines", () => {
    const r = pauseReply(outcome({ whole: ["2030-01-08"] }), { ...context, planName: "Large (Veg)", autoMove: true, capped: true });
    expect(r.body).toContain("Plan: Large (Veg)\n");
    expect(r.body).toContain("added to the end of your plan");
    expect(r.body).toContain("still counts");
  });

  it("leaves Undo out when the days do not fit in it", () => {
    const r = pauseReply(outcome({ whole: run("2030-01-08", 40) }), context);
    expect(labels(r)).toEqual(["Menu"]);
    expect(r.body).toContain("tap Menu, More, then Resume days");
    expect(() => toMetaMessage("1", r, "1")).not.toThrow();
  });

  it("fits Meta's limits in the worst case", () => {
    const d = run("2030-09-01", 20, 17);
    for (const n of [0, 5, 20]) {
      const o = outcome({ whole: d.slice(0, n), movedToEnd: d.slice(n, n + 5), tooLate: d.slice(n + 5, n + 10), stuck: d.slice(n + 10) });
      expect(() => toMetaMessage("1", pauseReply(o, { ...context, planName: LONG_PLAN, autoMove: true, capped: true, siteUrl: `https://${"s".repeat(60)}.test` }), "1")).not.toThrow();
    }
  });
});

describe("resumeReply", () => {
  it("fits Meta's limits with 20 week-long deliveries in every group", () => {
    const d = run("2030-09-01", 140, 9);
    const closed = [{ dates: d, holidayName: "h".repeat(300), placed: true }, { dates: d, holidayName: "H", placed: false }];
    const r = resumeReply({ resumed: d, reclosed: closed, unchanged: d }, { planName: LONG_PLAN, now: NOW, today: TODAY });
    expect(() => toMetaMessage("1", r, "1")).not.toThrow();
    expect(r.body).toMatch(/Back on: .* more/);
  });
});

describe("limitReached", () => {
  const none = { maxPauses: null, maxPauseStretchDays: null, maxPauseDaysTotal: null };
  it.each([
    [{}, { count: 9, daysUsed: 90 }, null],
    [{ maxPauses: 2, maxPauseDaysTotal: 10, maxPauseStretchDays: 5 }, { count: 1, daysUsed: 9 }, null],
    [{ maxPauses: 2 }, { count: 2, daysUsed: 2 }, "Your plan allows 2 pauses, and none are left."],
    [{ maxPauseDaysTotal: 10 }, { count: 1, daysUsed: 11 }, "Your plan allows 10 paused days in total, and none are left."],
    [{ maxPauses: 0 }, { count: 0, daysUsed: 0 }, "Your plan doesn't allow pauses."],
    [{ maxPauseDaysTotal: 0 }, { count: 0, daysUsed: 0 }, "Your plan doesn't allow pauses."],
    [{ maxPauseStretchDays: 0 }, { count: 0, daysUsed: 0 }, "Your plan doesn't allow pauses."],
  ])("%j with %j used", (limits, used, said) => {
    expect(limitReached({ ...none, ...limits }, used)).toBe(said);
  });
});

describe("moving", () => {
  const c = { orderId: "ord_123456789012", planName: null, now: NOW };
  it.each([
    ["This delivery is locked — its cutoff has passed", "too late to move that tiffin"],
    ["This tiffin is on hold. Release it to a new day after midnight, once Tue, Sep 22's deliveries are reconciled.", "once its delivery day is over"],
    ["This delivery has already been rescheduled", "already moved"],
    ["That day's cutoff has already passed", "Choose another day"],
    ["Kitchen is closed on Fri, Jan 11: Founders Day", "Our kitchen is closed on that day"],
    ["The kitchen is closed that day. Remove the holiday to bring this delivery back.", "Our kitchen is closed that day. Please check your plan."],
    ["Your earlier plan already delivers on Fri, Jan 11. Pick another day.", "Another plan of yours"],
    ["A delivery can carry at most 3 tiffins.", "is full"],
    ["A tiffin can be moved up to Fri, Feb 8.", "too far ahead"],
    ["You can edit your plan once we confirm your payment.", "once we confirm your payment"],
    ["A make-up delivery cannot be skipped or paused", "Please check your plan and try again."],
    ["Delivery not found", "Please check your plan and try again."],
  ])("answers %s in our own words", (internal, said) => {
    const { body } = moveRefusedReply(internal, c);
    expect(body).toMatch(/^Nothing was changed\. /);
    expect(body).toContain(said);
    expect(body).not.toMatch(/Founders|make-up|cutoff|reconciled|Jan|Feb|Sep/);
  });

  it("fits Meta's limits with the longest plan name", () => {
    const long = { ...c, planName: `${"n".repeat(60)} (${"d".repeat(40)}), last delivery tomorrow, Wed 28 Dec` };
    const source = { deliveryId: "dlv_123456789012", date: "2030-01-12", title: "Sat 12 Jan", arrives: "2030-01-11", tiffins: 20, each: 10, state: "upcoming" as const, version: "zzzzzzzz" };
    const target = { date: "2030-01-19", carriedOn: "2030-01-18", joins: true };
    for (const r of [moveQuestion(source, target, long), movedReply(source, target, long)]) expect(() => toMetaMessage("16475550142", r, "1")).not.toThrow();
  });
});

describe("refusedReply", () => {
  const limits = { maxPauses: 2, maxPauseStretchDays: 5, maxPauseDaysTotal: 10 };
  it.each([
    ["pause limit reached", "2 pauses"],
    ["pause range too long", "5 days"],
    ["pause days limit exceeded", "10 paused days"],
    ["Cutoff has passed for those days", "too late"],
    ["There are no paused days to resume for those dates", "too late"],
    ["You can edit your plan once we confirm your payment.", "once we confirm your payment"],
  ])("%s", (internal, shown) => {
    const { body } = refusedReply(internal, limits, { planName: null, now: NOW });
    expect(body).toContain(shown);
    expect(body).toContain("Nothing was changed");
  });

  it.each(["pause limit reached", "pause range too long", "pause days limit exceeded"])("says a limit of 0 allows no pauses: %s", (internal) => {
    const none = { maxPauses: 0, maxPauseStretchDays: 0, maxPauseDaysTotal: 0 };
    expect(refusedReply(internal, none, { planName: null, now: NOW }).body).toBe("Nothing was changed. Your plan doesn't allow pauses.");
  });

  it("never shows a message it does not know", () => {
    const { body } = refusedReply("Cannot pause an order that is zombie", limits, { planName: null, now: NOW });
    expect(body).toContain("Nothing was changed");
    expect(body).not.toContain("zombie");
  });
});
