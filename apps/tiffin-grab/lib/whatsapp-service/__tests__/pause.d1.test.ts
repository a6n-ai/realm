import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

// A tiffin that cannot move is logged as an error on purpose.
vi.mock("@foundry/commons/logger", () => ({ createLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) }));

import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { testDeps } from "@/lib/deliveries/__tests__/calendar-fixture";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import type { Incoming } from "../incoming";
import { toMetaMessage } from "../meta-api";
import { pausableDays, resumableTrips } from "../plan.d1";
import { processMessage } from "../process.d1";
import { actionId, readActionId, type Action, type Reply } from "../replies";
import { route, type RouterDeps } from "../router.d1";
import { NOW, secondPlan, seedPlan } from "./fixture";

const WA = "CA.111";
const PHONE = "16475550142";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SITE = "https://example.test";
const LINK = `${SITE}/me/deliveries`;

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 18 } as never);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });
beforeEach(async () => {
  for (const t of [s.whatsappLinks, s.whatsappMessages, s.whatsappSessions, s.payments, s.subscriptionPauses, s.orderActivities, s.deliveryMoves, s.deliveries, s.holidays, s.orders, s.users]) await h.db.delete(t);
  await h.db.update(s.app).set({ defaultMaxPauses: null, defaultMaxPauseDaysTotal: null, defaultMaxPauseStretchDays: null });
});

const calendar = (o: Parameters<typeof testDeps>[0] = {}) => ({ ...testDeps(o), source: "whatsapp" as const });
const deps = (over: Partial<RouterDeps> = {}): RouterDeps => ({ calendar: { ...d1CalendarDeps(h.db), source: "whatsapp" }, siteUrl: SITE, timezone: "UTC", hours: null, now: NOW, ...over });
const hooks = () => ({ applying: vi.fn(async () => {}), endMenu: vi.fn() });

let n = 0;
const base = () => ({ messageId: `wamid.${++n}`, waUserId: WA, phone: PHONE, at: NOW });
const tapOf = (action: Action, order: string | null, extra = "", at = NOW): Incoming => ({ ...base(), kind: "tap", id: actionId(action, order, at, extra) });
const formOf = (action: Action, order: string | null, days: string[], at = NOW): Incoming => ({ ...base(), kind: "form", token: actionId(action, order, at), days });
const send = (m: Incoming, over: Partial<RouterDeps> = {}, hk = hooks()) => route(h.db, m, hk, deps(over));

const labels = (r: Reply) => (r.kind === "buttons" ? r.buttons.map((b) => b.label) : []);
const press = (r: Reply, label: string): Incoming => ({ ...base(), kind: "tap", id: r.kind === "buttons" ? r.buttons.find((b) => b.label === label)!.id : "" });
const connect = (userId: string) => h.db.insert(s.whatsappLinks).values({ waUserId: WA, userId, phone: PHONE });
const statuses = async (orderId: string) =>
  Object.fromEntries((await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId)).orderBy(s.deliveries.deliveryDate)).map((r) => [r.deliveryDate, r.status]));
const everything = async () => JSON.stringify([await h.db.select().from(s.deliveries), await h.db.select().from(s.subscriptionPauses), await h.db.select().from(s.orderActivities)]);
const dates = (count: number, from = "2030-01-08") => Array.from({ length: count }, (_, i) => new Date(Date.parse(from) + i * DAY).toISOString().slice(0, 10));

const WEEK = [{ date: "2030-01-07" }, { date: "2030-01-08" }, { date: "2030-01-09" }];
const STUCK = `We couldn't move every tiffin for Sat 12 Jan, so at least one still comes. Check it on the website: ${LINK}`;
const WEEKEND = { date: "2030-01-11", covers: ["2030-01-11", "2030-01-12"] };
async function customer(days: Parameters<typeof seedPlan>[1] = WEEK) {
  const m = await seedPlan(h.db, days);
  await connect(m.userId);
  return { ...m, id: m.order.id };
}
/** Nothing is written and the change never starts. */
async function expectUntouched(m: Incoming, over: Partial<RouterDeps> = {}): Promise<Reply> {
  const before = await everything();
  const hk = hooks();
  const r = await send(m, over, hk);
  expect(await everything()).toBe(before);
  expect(hk.applying).not.toHaveBeenCalled();
  return r;
}

describe("pausableDays", () => {
  it("offers the next 20 and says when there are more", async () => {
    const m = await customer(dates(21).map((date) => ({ date })));
    const some = await pausableDays(h.db, m.id, NOW);
    expect(some.days.map((d) => d.id)).toEqual(dates(20));
    expect(some.days[0]!.title).toBe("Tue 8 Jan");
    expect(some.more).toBe(true);
    await h.db.delete(s.deliveries).where(eq(s.deliveries.deliveryDate, dates(21)[20]!));
    expect(await pausableDays(h.db, m.id, NOW)).toMatchObject({ more: false, days: { length: 20 } });
  });

  it("leaves out paused, past-cutoff and moved-away days", async () => {
    const m = await customer([{ date: "2030-01-07", cutoffAt: NOW }, { date: "2030-01-08", status: "paused" }, { date: "2030-01-09" }, { date: "2030-01-10" }]);
    const [moved, target] = await Promise.all(["2030-01-09", "2030-01-10"].map(async (d) => (await h.db.select().from(s.deliveries).where(eq(s.deliveries.deliveryDate, d)))[0]!));
    await h.db.update(s.deliveries).set({ mergedIntoDeliveryId: target!.id }).where(eq(s.deliveries.id, moved!.id));
    expect(await pausableDays(h.db, m.id, NOW)).toEqual({ days: [{ id: "2030-01-10", title: "Thu 10 Jan" }], more: false });
  });
});

describe("resumableTrips", () => {
  it("offers a whole delivery as one choice and leaves out past-cutoff pauses", async () => {
    const m = await customer([{ date: "2030-01-07", status: "paused", cutoffAt: NOW }, { ...WEEKEND, status: "paused" }, { date: "2030-01-14" }]);
    expect(await resumableTrips(h.db, m.id, NOW)).toEqual({ days: [{ id: "2030-01-11+2030-01-12", title: "Fri 11 Jan (with Sat 12)" }], more: false });
  });

  it("leaves out a delivery that shares a day with another one, and says there is more", async () => {
    const m = await customer([{ ...WEEKEND, status: "paused" }, { date: "2030-01-14", covers: ["2030-01-12", "2030-01-14"], status: "paused" }]);
    expect(await resumableTrips(h.db, m.id, NOW)).toMatchObject({ more: true, days: [{ id: "2030-01-11+2030-01-12" }] });
    expect((await expectUntouched(formOf("resume", m.id, ["2030-01-14"]))).body).toContain("Nothing was changed");
  });

  it("offers 20 at most", async () => {
    const m = await customer(dates(21).map((date) => ({ date, status: "paused" as const })));
    expect(await resumableTrips(h.db, m.id, NOW)).toMatchObject({ more: true, days: { length: 20 } });
  });
});

describe("the forms", () => {
  it("lists the days, with the website link for WhatsApp Web", async () => {
    const m = await customer();
    const r = await expectUntouched(tapOf("pause", m.id));
    expect(r).toMatchObject({ kind: "days", submit: "Pause", days: [{ id: "2030-01-07", title: "Mon 7 Jan" }, { id: "2030-01-08" }, { id: "2030-01-09" }] });
    expect(r.kind === "days" && readActionId(r.token)).toMatchObject({ action: "pause", orderId: m.id, at: NOW });
    expect(r.body).toContain(LINK);
    expect(r.body).not.toContain("Plan:");
  });

  it("says when there are more days than fit", async () => {
    const m = await customer(dates(21).map((date) => ({ date })));
    const r = await send(tapOf("pause", m.id));
    expect(r.body).toContain("next 20");
    expect(() => toMetaMessage(PHONE, r, "1")).not.toThrow();
  });

  it("names the plan only when there are several", async () => {
    const m = await customer();
    await secondPlan(h.db, m.order, [{ date: "2030-01-20" }]);
    expect((await send(tapOf("pause", m.id))).body).toContain("Plan: Size (Plan)");
    expect((await send(formOf("pause", m.id, ["2030-01-08"]))).body).toContain("Plan: Size (Plan)");
  });

  it("sends no empty form", async () => {
    const m = await customer([{ date: "2030-01-07", cutoffAt: NOW }]);
    const pause = await expectUntouched(tapOf("pause", m.id));
    expect(pause.kind).toBe("buttons");
    expect(pause.body).toContain("no upcoming days");
    const resume = await expectUntouched(tapOf("resume", m.id));
    expect(resume.body).toContain("no paused days");
    expect(resume.body).not.toContain("moved");
  });

  it.each([
    [{ defaultMaxPauses: 1 }, "Your plan allows 1 pause, and none are left."],
    [{ defaultMaxPauseDaysTotal: 1 }, "Your plan allows 1 paused day in total, and none are left."],
    [{ defaultMaxPauses: 0 }, "Your plan doesn't allow pauses."],
    [{ defaultMaxPauseDaysTotal: 0 }, "Your plan doesn't allow pauses."],
    [{ defaultMaxPauseStretchDays: 0 }, "Your plan doesn't allow pauses."],
  ])("sends no pause form when none are left, and still offers Resume: %j", async (limit, said) => {
    const m = await customer();
    await send(formOf("pause", m.id, ["2030-01-08"]));
    await h.db.update(s.app).set(limit);
    const r = await expectUntouched(tapOf("pause", m.id));
    expect(r.body).toBe(said);
    expect(labels(r)).toEqual(["Menu"]);
    expect((await send(tapOf("resume", m.id))).kind).toBe("days");
    expect((await send(formOf("resume", m.id, ["2030-01-08"]))).body).toBe("Back on: Tue 8 Jan.");
  });

  it("points paused days past their cutoff to Move", async () => {
    const m = await customer([{ date: "2030-01-07" }, { date: "2030-01-09" }]);
    await send(formOf("pause", m.id, ["2030-01-07", "2030-01-09"]));
    const later = { now: NOW + 7 * HOUR };
    await send(tapOf("menu", m.id), later); // Any reply first turns a pause past its cutoff into a hold.
    const some = await expectUntouched(tapOf("resume", m.id), later);
    expect(some).toMatchObject({ kind: "days", submit: "Resume", days: [{ id: "2030-01-09" }] });
    expect(some.body).toContain("can only be moved");
    await h.db.delete(s.deliveries).where(eq(s.deliveries.deliveryDate, "2030-01-09"));
    const none = await expectUntouched(tapOf("resume", m.id), later);
    expect(none.body).toContain("can only be moved");
    expect(labels(none)).toEqual(["Move a tiffin", "Menu"]);
  });

  it("explains trials, locked and website-only plans instead", async () => {
    const m = await customer();
    const refused = async (line: string) => {
      for (const said of [tapOf("pause", m.id), tapOf("resume", m.id), tapOf("undo", m.id, "2030-01-08"), formOf("pause", m.id, ["2030-01-08"])]) {
        const r = await expectUntouched(said);
        expect(r.kind).toBe("buttons");
        expect(r.body).toContain(line);
        expect(r.body).toContain(LINK);
      }
    };
    await h.db.update(s.plans).set({ planType: "healthy" }).where(eq(s.plans.id, m.order.planId));
    await refused("Manage this plan on the website");
    await h.db.update(s.plans).set({ planType: "tiffin" }).where(eq(s.plans.id, m.order.planId));
    await h.db.update(s.orders).set({ trialLength: 2 });
    await refused("A trial can't be paused");
    await h.db.update(s.orders).set({ trialLength: null });
    await h.db.insert(s.payments).values({ orderId: m.id, organizationId: m.order.organizationId, amount: "200.00", method: "etransfer", status: "pending_verification" } as never);
    await refused("once we confirm your payment");
  });
});

describe("pausing", () => {
  it("pauses the ticked days once, names them and records WhatsApp", async () => {
    const m = await customer();
    const hk = hooks();
    let atStart: unknown;
    hk.applying.mockImplementation(async () => { atStart = await statuses(m.id); });
    const r = await send(formOf("pause", m.id, ["2030-01-08", "2030-01-09"]), {}, hk);
    expect(r.body).toBe("Paused: Tue 8 and Wed 9 Jan.");
    expect(labels(r)).toEqual(["Undo", "Menu"]);
    expect(hk.applying).toHaveBeenCalledTimes(1);
    expect(atStart).toEqual({ "2030-01-07": "scheduled", "2030-01-08": "scheduled", "2030-01-09": "scheduled" });
    expect(await statuses(m.id)).toEqual({ "2030-01-07": "scheduled", "2030-01-08": "paused", "2030-01-09": "paused" });
    expect(await h.db.select().from(s.orderActivities)).toMatchObject([{ type: "paused", source: "whatsapp", createdBy: m.userId }]);
  });

  it("says a day off a delivery that still goes out moved to the end, without Undo", async () => {
    const m = await customer([WEEKEND, { date: "2030-01-14" }]);
    const r = await send(formOf("pause", m.id, ["2030-01-12"]), { calendar: calendar() });
    expect(r.body).toContain("moved to the end of your plan: Sat 12 Jan");
    expect(labels(r)).toEqual(["Menu"]);
  });

  it("undoes only the whole deliveries of a mixed pause", async () => {
    const m = await customer([{ date: "2030-01-09" }, WEEKEND, { date: "2030-01-14" }]);
    const r = await send(formOf("pause", m.id, ["2030-01-09", "2030-01-12"]), { calendar: calendar() });
    expect(r.body).toContain("Paused: Wed 9 Jan.");
    const undo = press(r, "Undo");
    expect(undo.kind === "tap" && readActionId(undo.id)?.extra).toBe("2030-01-09");
  });

  it("says when a tiffin could not leave its delivery", async () => {
    const m = await customer([WEEKEND]);
    const r = await send(formOf("pause", m.id, ["2030-01-12"]), { calendar: calendar({ days: [] }) });
    expect(r.body).toBe(STUCK);
    expect(labels(r)).toEqual(["Menu"]);
  });

  it.each([["both", 0], ["one", 1]])("on a day with two tiffins, says only what is true when %s cannot move", async (_, movable) => {
    const m = await customer([WEEKEND]);
    const [trip] = await h.db.select().from(s.deliveries);
    await h.db.insert(s.deliveryExtraTiffins).values({ deliveryId: trip!.id, eatDate: "2030-01-12", organizationId: m.order.organizationId } as never);
    await h.db.update(s.deliveries).set({ tiffinUnits: 3 }).where(eq(s.deliveries.id, trip!.id));
    let moves = 0;
    const cal = calendar();
    const moveEnv: typeof cal.moveEnv = async (order) => {
      if (++moves > movable) throw new Error("cannot move");
      return cal.moveEnv(order);
    };
    const r = await send(formOf("pause", m.id, ["2030-01-12"]), { calendar: { ...cal, moveEnv } });
    expect(moves).toBe(2);
    expect(await h.db.select().from(s.deliveryMoves)).toHaveLength(movable);
    expect(r.body).toBe(STUCK);
  });

  it("changes nothing when the form comes back after the cutoff", async () => {
    const m = await customer();
    const r = await expectUntouched(formOf("pause", m.id, ["2030-01-07"]), { now: NOW + 7 * HOUR });
    expect(r.body).toContain("Nothing was changed");
    expect(r.body).toContain("too late");
  });

  it("pauses what it can and says which day was too late or gone from the plan", async () => {
    const m = await customer();
    const r = await send(formOf("pause", m.id, ["2030-01-07", "2030-01-08", "2030-03-01"]), { now: NOW + 7 * HOUR });
    expect(r.body).toContain("Paused: Tue 8 Jan.");
    expect(r.body).toContain("Not changed: Mon 7 Jan and Fri 1 Mar (too late");
    expect(await statuses(m.id)).toMatchObject({ "2030-01-07": "scheduled", "2030-01-08": "paused" });
  });

  it.each([
    [{ defaultMaxPauses: 0 }, "Your plan doesn't allow pauses."],
    [{ defaultMaxPauseStretchDays: 0 }, "Your plan doesn't allow pauses."],
    [{ defaultMaxPauseDaysTotal: 0 }, "Your plan doesn't allow pauses."],
    [{ defaultMaxPauseStretchDays: 1 }, "1 day in one pause"],
    [{ defaultMaxPauseDaysTotal: 1 }, "1 paused day in total"],
  ])("refuses the whole selection over a limit: %j", async (limit, shown) => {
    const m = await customer();
    await h.db.update(s.app).set(limit);
    const before = await everything();
    const r = await send(formOf("pause", m.id, ["2030-01-08", "2030-01-09"]));
    expect(r.body).toContain("Nothing was changed");
    expect(r.body).toContain(shown);
    expect(await everything()).toBe(before);
  });

  it("mentions the end of the plan when paused days are added there", async () => {
    const m = await customer();
    expect((await send(formOf("pause", m.id, ["2030-01-08"]))).body).not.toContain("end of your plan");
    await h.db.update(s.orders).set({ autoMovePaused: true });
    expect((await send(formOf("pause", m.id, ["2030-01-09"]))).body).toContain("added to the end of your plan");
  });

  it("lets a failure after the change starts surface as an ordinary error", async () => {
    const m = await customer([WEEKEND]);
    const broken = { ...calendar(), isWeekly: async () => { throw new Error("D1 is down"); } };
    const hk = hooks();
    await expect(send(formOf("pause", m.id, ["2030-01-12"]), { calendar: broken }, hk)).rejects.toThrow("D1 is down");
    expect(hk.applying).toHaveBeenCalledTimes(1);
  });
});

describe("untrusted forms", () => {
  it("acts on the plan the form names, not the remembered one", async () => {
    const m = await customer();
    const other = await secondPlan(h.db, m.order, [{ date: "2030-01-08" }, { date: "2030-01-21" }]);
    await h.db.update(s.whatsappLinks).set({ orderId: other.id });
    const r = await send(formOf("pause", m.id, ["2030-01-08"]));
    expect(r.body).toBe("Plan: Size (Plan), last delivery Wed 9 Jan\nPaused: Tue 8 Jan.");
    expect(await statuses(m.id)).toMatchObject({ "2030-01-08": "paused" });
    expect(await statuses(other.id)).toEqual({ "2030-01-08": "scheduled", "2030-01-21": "scheduled" });
  });

  it("changes nothing for another customer's plan, an old form or another action", async () => {
    const stranger = await seedPlan(h.db, WEEK, "Ravi");
    const m = await customer();
    for (const said of [
      formOf("pause", stranger.order.id, ["2030-01-08"]),
      formOf("resume", stranger.order.id, ["2030-01-08"]),
      formOf("pause", null, ["2030-01-08"]),
      formOf("pause", m.id, ["2030-01-08"], NOW - DAY),
      formOf("undo", m.id, ["2030-01-08"]),
      formOf("pick", m.id, ["2030-01-08"]),
      { ...base(), kind: "form", token: "junk", days: ["2030-01-08"] } satisfies Incoming,
    ]) {
      expect((await expectUntouched(said)).body).toContain("nothing was changed");
    }
    expect((await expectUntouched(tapOf("undo", stranger.order.id, "2030-01-08"))).body).toContain("Hi");
  });

  it("changes nothing for days that are not dates, or too many", async () => {
    const m = await customer();
    for (const days of [[], ["2030-02-31"], ["2030-01-08", "x'; drop"], [""], dates(21)]) {
      for (const action of ["pause", "resume"] as const) {
        const r = await expectUntouched(formOf(action, m.id, days));
        expect(r.body).toContain("Nothing was changed");
        expect(r.body).not.toContain("drop");
      }
    }
    await expectUntouched(formOf("pause", m.id, ["2031-05-05"]));
  });
});

describe("resuming", () => {
  it("Undo resumes exactly the paused days, and the pause still counts on a capped plan", async () => {
    const m = await customer([{ date: "2030-01-07", status: "paused" }, { date: "2030-01-08" }, WEEKEND]);
    await h.db.update(s.app).set({ defaultMaxPauses: 3 });
    const paused = await send(formOf("pause", m.id, ["2030-01-08", "2030-01-11", "2030-01-12"]));
    expect(paused.body).toContain("still counts");
    const hk = hooks();
    const r = await send(press(paused, "Undo"), {}, hk);
    expect(hk.applying).toHaveBeenCalledTimes(1);
    expect(r.body).toContain("Back on: Tue 8, Fri 11 and Sat 12 Jan.");
    expect(await statuses(m.id)).toEqual({ "2030-01-07": "paused", "2030-01-08": "scheduled", "2030-01-11": "scheduled" });
    const again = await expectUntouched(press(paused, "Undo"));
    expect(again.body).toContain("Nothing was changed");
  });

  it("Undo after the cutoff changes nothing", async () => {
    const m = await customer();
    const paused = await send(formOf("pause", m.id, ["2030-01-07"]));
    const later = { now: NOW + 7 * HOUR };
    await send(tapOf("menu", m.id), later); // Any reply first turns a pause past its cutoff into a hold.
    const r = await expectUntouched(press(paused, "Undo"), later);
    expect(r.body).toContain("too late");
  });

  it("brings back every eating day on the delivery, even if the form names one", async () => {
    const m = await customer([{ ...WEEKEND, status: "paused" }, { date: "2030-01-14" }]);
    const r = await send(formOf("resume", m.id, ["2030-01-12"]), { calendar: calendar() });
    expect(r.body).toBe("Back on: Fri 11 and Sat 12 Jan.");
    expect(await h.db.select().from(s.deliveryMoves)).toEqual([]);
  });

  it("says which deliveries were too late", async () => {
    const m = await customer([{ date: "2030-01-07", status: "paused" }, { date: "2030-01-09", status: "paused" }]);
    const r = await send(formOf("resume", m.id, ["2030-01-07", "2030-01-09"]), { now: NOW + 7 * HOUR });
    expect(r.body).toContain("Back on: Wed 9 Jan.");
    expect(r.body).toContain("Not changed: tomorrow, Mon 7 Jan (too late");
  });

  it("reports a delivery a holiday closed again, with every day on it", async () => {
    const m = await customer([{ ...WEEKEND, status: "paused" }, { date: "2030-01-14" }]);
    await h.db.insert(s.holidays).values({ organizationId: m.order.organizationId!, date: "2030-01-11", name: "Founders Day" } as never);
    const r = await send(formOf("resume", m.id, ["2030-01-11+2030-01-12"]), { calendar: calendar() });
    expect(r.body).not.toContain("Back on");
    expect(r.body).toContain("Closed for Founders Day: Fri 11 and Sat 12 Jan.");
    expect(r.body).toContain("end of your plan");
  });
});

describe("a repeated message", () => {
  it("does not pause twice, whether the reply failed or was sent", async () => {
    const m = await customer();
    const handle = vi.fn((msg: Incoming, hk: Parameters<typeof route>[2]) => route(h.db, msg, hk, deps({ now: undefined })));
    const out = vi.fn(async (_to: string, _r: Reply) => ({ sentId: "wamid.out" })).mockRejectedValueOnce(new Error("Meta is down"));
    // The person's lease runs on the real clock.
    const at = Date.now();
    const form = { ...formOf("pause", m.id, ["2030-01-08"], at), at };
    const run = () => processMessage(h.db, form, { handle, send: out, off: false });
    await expect(run()).rejects.toThrow("Meta is down");
    const after = await everything();
    expect(await run()).toBe("done");
    expect(await run()).toBe("duplicate");
    expect(handle).toHaveBeenCalledTimes(1);
    expect(out.mock.calls[1]![1].body).toBe("Paused: Tue 8 Jan.");
    expect(await everything()).toBe(after);
    expect(await h.db.select().from(s.subscriptionPauses)).toHaveLength(1);
  });
});
