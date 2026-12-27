import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { testDeps } from "@/lib/deliveries/__tests__/calendar-fixture";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { moveTiffinFor } from "@/lib/deliveries/customer-changes.d1";
import type { Incoming } from "../incoming";
import { toMetaMessage } from "../meta-api";
import { loadChatPlans, moveSources, moveTargets } from "../plan.d1";
import { processMessage } from "../process.d1";
import { actionId, readActionId, type Action, type Reply } from "../replies";
import { route, type RouterDeps } from "../router.d1";
import { NOW, secondPlan, seedPlan } from "./fixture";

const WA = "CA.111";
const PHONE = "16475550142";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SITE = "https://example.test";
const GONE = "Nothing was changed. That choice is no longer available.";
const CHANGED = "Your plan has changed since I asked, so this tap changed nothing. Please choose again.";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 18 } as never);
  await h.db.insert(s.dishCategories).values({ key: "wknd", label: "Weekend", weekend: true } as never);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });
beforeEach(async () => {
  for (const t of [s.whatsappLinks, s.whatsappMessages, s.whatsappSessions, s.payments, s.subscriptionPauses, s.orderActivities, s.deliveryMoves, s.deliveryExtraTiffins, s.deliveries, s.holidays, s.foodCategories, s.mealSizeItems, s.orders, s.users]) await h.db.delete(t);
  await h.db.update(s.app).set({ moveWindowDays: 7, timezone: "UTC", cutoffHour: 18 });
});

const deps = (over: Partial<RouterDeps> = {}): RouterDeps => ({ calendar: { ...d1CalendarDeps(h.db), source: "whatsapp" }, siteUrl: SITE, timezone: "UTC", hours: null, now: NOW, ...over });
const hooks = () => ({ applying: vi.fn(async () => {}), endMenu: vi.fn() });

let n = 0;
const base = () => ({ messageId: `wamid.${++n}`, waUserId: WA, phone: PHONE, at: NOW });
const tapId = (id: string): Incoming => ({ ...base(), kind: "tap", id });
const tapOf = (action: Action, order: string | null, extra = "", at = NOW) => tapId(actionId(action, order, at, extra));
const send = (m: Incoming, over: Partial<RouterDeps> = {}, hk = hooks()) => route(h.db, m, hk, deps(over));

const labels = (r: Reply) => (r.kind === "buttons" ? r.buttons.map((b) => b.label) : r.kind === "list" ? r.rows.map((x) => x.title) : []);
const press = (r: Reply, label: string): Incoming => {
  const id = r.kind === "buttons" ? r.buttons.find((b) => b.label === label)?.id : r.kind === "list" ? r.rows.find((x) => x.title === label)?.id : null;
  if (!id) throw new Error(`No "${label}" in ${labels(r).join(", ")}`);
  return tapId(id);
};
const connect = (userId: string) => h.db.insert(s.whatsappLinks).values({ waUserId: WA, userId, phone: PHONE });
const rows = (orderId: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId)).orderBy(s.deliveries.deliveryDate);
const going = async (orderId: string) => Object.fromEntries((await rows(orderId)).filter((r) => r.status === "scheduled").map((r) => [r.deliveryDate, [...(r.coversDates ?? [])].sort().join("+")]));
const everything = async () => JSON.stringify([await h.db.select().from(s.deliveries), await h.db.select().from(s.deliveryExtraTiffins), await h.db.select().from(s.deliveryMoves), await h.db.select().from(s.orderActivities)]);
/** Weekdays only. */
const weekdays = (count: number, from = "2030-01-07") => {
  const out: string[] = [];
  for (let t = Date.parse(from); out.length < count; t += DAY) if (![0, 6].includes(new Date(t).getUTCDay())) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};

const WEEK = [{ date: "2030-01-07" }, { date: "2030-01-08" }, { date: "2030-01-09" }];
const WEEKEND = { date: "2030-01-11", covers: ["2030-01-11", "2030-01-12"] };
type Days = Parameters<typeof seedPlan>[1];
async function customer(days: Days = WEEK) {
  const m = await seedPlan(h.db, days);
  await connect(m.userId);
  // The meal has a weekend dish, so Saturday and Sunday can be chosen.
  await h.db.insert(s.mealSizeItems).values({ mealSizeId: m.order.mealSizeId, planId: m.order.planId, name: "Sweet", category: "wknd", tuAmount: "1.00" } as never);
  return { ...m, id: m.order.id };
}
const extraTiffin = async (orderId: string, date: string, eat = date) => {
  const row = (await rows(orderId)).find((r) => r.deliveryDate === date)!;
  await h.db.insert(s.deliveryExtraTiffins).values({ deliveryId: row.id, eatDate: eat, organizationId: row.organizationId } as never);
  await h.db.update(s.deliveries).set({ tiffinUnits: row.tiffinUnits + 1 }).where(eq(s.deliveries.id, row.id));
};
const pausedOn = (order: { id: string; organizationId: string | null }, dates: string[]) =>
  h.db.insert(s.subscriptionPauses).values({ orderId: order.id, organizationId: order.organizationId, fromDate: dates[0], untilDate: dates.at(-1), deliveryDates: dates, releasedDates: [], isIndefinite: false, resumedAt: new Date(NOW) } as never);
const holiday = (organizationId: string | null, date: string) => h.db.insert(s.holidays).values({ organizationId, date, name: "Founders Day" } as never);

const sources = async (m: { userId: string; id: string }, now = NOW) => (await moveSources(h.db, m.userId, m.id, now)).map((x) => x.date);
const targets = async (m: { userId: string; id: string }, date: string, now = NOW) => {
  const from = (await moveSources(h.db, m.userId, m.id, now)).find((x) => x.date === date)!;
  return moveTargets(h.db, m.userId, m.id, from, now);
};
/** Nothing is written and the change never starts. */
async function expectUntouched(m: Incoming, over: Partial<RouterDeps> = {}): Promise<Reply> {
  const before = await everything();
  const hk = hooks();
  const r = await send(m, over, hk);
  expect(await everything()).toBe(before);
  expect(hk.applying).not.toHaveBeenCalled();
  return r;
}
/** The question for `from` to `to`, reached by tapping through both lists. */
async function ask(m: { id: string }, from: string, to: string, over: Partial<RouterDeps> = {}): Promise<Reply> {
  const which = await expectUntouched(tapOf("move", m.id), over);
  return expectUntouched(press(await expectUntouched(press(which, from), over), to), over);
}

describe("moveSources", () => {
  it("offers upcoming and paused days, and paused days past their cutoff however old", async () => {
    const m = await customer([
      { date: "2029-12-10", status: "skipped" }, { date: "2030-01-04", status: "paused" }, { date: "2030-01-07" }, { date: "2030-01-09", status: "paused" }, WEEKEND,
    ]);
    await pausedOn(m.order, ["2029-12-10", "2030-01-04", "2030-01-09"]);
    await loadChatPlans(h.db, m.userId, NOW); // Turns a pause past its cutoff into a hold, as every message does.
    expect(await sources(m)).toEqual(["2029-12-10", "2030-01-04", "2030-01-07", "2030-01-09", "2030-01-11", "2030-01-12"]);
  });

  it("leaves out delivered, closed, already moved and holiday days", async () => {
    const m = await customer([{ date: "2030-01-02" }, { date: "2030-01-03" }, { date: "2030-01-04" }, { date: "2030-01-07", cutoffAt: NOW }, { date: "2030-01-08" }, { date: "2030-01-09" }, { date: "2030-01-10", status: "paused" }]);
    const at = async (date: string) => (await rows(m.id)).find((r) => r.deliveryDate === date)!;
    await h.db.update(s.deliveries).set({ optimoCompletionStatus: "success" }).where(eq(s.deliveries.id, (await at("2030-01-03")).id));
    // The website offers a failed drop still marked scheduled, but the move itself refuses it.
    await h.db.update(s.deliveries).set({ optimoCompletionStatus: "failed" }).where(eq(s.deliveries.id, (await at("2030-01-04")).id));
    const [closed] = await h.db.insert(s.holidays).values({ organizationId: m.order.organizationId!, date: "2030-01-10", name: "Founders Day" } as never).returning();
    await h.db.update(s.deliveries).set({ holidayId: closed!.id }).where(eq(s.deliveries.id, (await at("2030-01-10")).id));
    await moveTiffinFor(h.db, { caller: { userId: m.userId, staff: null }, deps: deps().calendar, now: NOW }, (await at("2030-01-08")).id, "2030-01-15");
    expect(await sources(m)).toEqual(["2030-01-09", "2030-01-15"]);
  });

  it("offers nothing of another customer's plan", async () => {
    const m = await customer();
    const other = await seedPlan(h.db, WEEK, "Ravi");
    await expect(moveSources(h.db, other.userId, m.id, NOW)).rejects.toThrow("Could not read");
  });
});

describe("moveTargets", () => {
  it("every offered day is accepted by the server", async () => {
    const m = await customer([{ date: "2030-01-03", status: "skipped" }, { date: "2030-01-07" }, { date: "2030-01-09", status: "paused" }, { ...WEEKEND, covers: [...WEEKEND.covers, "2030-01-13"] }, { date: "2030-01-14" }]);
    await pausedOn(m.order, ["2030-01-03", "2030-01-09"]);
    await extraTiffin(m.id, "2030-01-14");
    await holiday(m.order.organizationId, "2030-01-10");
    await secondPlan(h.db, m.order, [{ date: "2030-01-17" }]);
    await loadChatPlans(h.db, m.userId, NOW);
    const tables = [s.orderActivities, s.deliveryMoves, s.deliveryExtraTiffins, s.deliveries] as const;
    const kept = await Promise.all(tables.map((t) => h.db.select().from(t)));
    let tried = 0;
    for (const from of await moveSources(h.db, m.userId, m.id, NOW)) {
      for (const to of await moveTargets(h.db, m.userId, m.id, from, NOW)) {
        const done = await moveTiffinFor(h.db, { caller: { userId: m.userId, staff: null }, deps: deps().calendar, now: NOW }, from.deliveryId, to.date, { from: from.date, count: 1 });
        expect(done.carriedOn, `${from.date} to ${to.date}`).toBe(to.carriedOn);
        tried++;
        for (const t of tables) await h.db.delete(t);
        for (const [i, t] of [...tables.entries()].reverse()) for (const { publicId: _, ...row } of kept[i] as Record<string, unknown>[]) await h.db.insert(t).values(row as never);
      }
    }
    expect(tried).toBeGreaterThan(40);
  });

  it("leaves out the day itself, holidays, closed days, full deliveries and days of another plan", async () => {
    const m = await customer([{ date: "2030-01-07" }, { date: "2030-01-09" }, { date: "2030-01-10", covers: ["2030-01-10", "2030-01-11", "2030-01-12"] }, { date: "2030-01-15" }]);
    await holiday(m.order.organizationId, "2030-01-14");
    await secondPlan(h.db, m.order, [{ date: "2030-01-16" }]);
    const dates = (await targets(m, "2030-01-09")).map((t) => t.date);
    expect(dates).toContain("2030-01-07");
    expect(dates).toContain("2030-01-08");
    for (const d of ["2030-01-06", "2030-01-09", "2030-01-10", "2030-01-14", "2030-01-16"]) expect(dates).not.toContain(d);
    expect((await targets(m, "2030-01-09", NOW + 7 * HOUR)).map((t) => t.date)).not.toContain("2030-01-07");
  });

  it("goes by each day's own cutoff when a food category closes its whole week", async () => {
    const m = await customer([{ date: "2030-01-09" }, { date: "2030-01-15" }]);
    expect((await targets(m, "2030-01-09")).map((t) => t.date)).toContain("2030-01-10");
    const [plan] = await h.db.select().from(s.plans).where(eq(s.plans.id, m.order.planId));
    await h.db.insert(s.foodCategories).values({ key: plan!.foodCategory, name: "Tiffin", template: "tiffin", cutoffWeekday: "sat", cutoffHour: 12 } as never);
    expect((await targets(m, "2030-01-09"))[0]!.date).toBe("2030-01-14");
  });

  it("says which delivery carries the day and whether it joins one, far ahead too", async () => {
    await h.db.update(s.app).set({ moveWindowDays: 30 });
    const m = await customer([{ date: "2030-01-09" }, { date: "2030-02-01" }, { date: "2030-02-04" }]);
    const all = await targets(m, "2030-01-09");
    expect(all.find((t) => t.date === "2030-01-12")).toEqual({ date: "2030-01-12", carriedOn: "2030-01-11", joins: false });
    expect(all.find((t) => t.date === "2030-02-02")).toEqual({ date: "2030-02-02", carriedOn: "2030-02-01", joins: true });
  });

  it("goes by the restaurant's midnight, not UTC's", async () => {
    // A day closes at the start of the day before it, so the first open day changes at local midnight.
    await h.db.update(s.app).set({ timezone: "America/Toronto", cutoffHour: 0 });
    const m = await customer([{ date: "2029-12-30", status: "skipped" }, { date: "2029-12-31", status: "skipped" }, { date: "2030-01-15" }]);
    const midnight = Date.UTC(2030, 0, 7, 5);
    const over = (now: number) => ({ timezone: "America/Toronto", now });

    expect(await sources(m, midnight - 1)).toEqual(["2029-12-30", "2029-12-31", "2030-01-15"]);
    expect((await targets(m, "2029-12-31", midnight - 1))[0]!.date).toBe("2030-01-08");
    expect(labels(await send(tapOf("move", m.id, "", midnight - 1), over(midnight - 1)))[0]).toBe("Sun 30 Dec");

    expect(await sources(m, midnight + 1)).toEqual(["2029-12-31", "2030-01-15"]);
    expect((await targets(m, "2029-12-31", midnight + 1))[0]!.date).toBe("2030-01-09");
    expect(labels(await send(tapOf("move", m.id, "", midnight + 1), over(midnight + 1)))[0]).toBe("Mon 31 Dec");
  });

  it("offers nothing for a tiffin that is not offered itself", async () => {
    const m = await customer();
    const [first] = await rows(m.id);
    expect(await moveTargets(h.db, m.userId, m.id, { deliveryId: first!.id, date: "2030-01-08" }, NOW)).toEqual([]);
    expect(await moveTargets(h.db, m.userId, m.id, { deliveryId: "dlv_nope", date: "2030-01-07" }, NOW)).toEqual([]);
  });
});

describe("the lists", () => {
  it("shows 9 and More days for 12 tiffins, then the other 3", async () => {
    const all = weekdays(12);
    const m = await customer(all.map((date) => ({ date })));
    const first = await expectUntouched(tapOf("move", m.id));
    expect(first).toMatchObject({ kind: "list", body: "Which tiffin?" });
    expect(labels(first)).toHaveLength(10);
    expect(labels(first)[0]).toBe("Mon 7 Jan");
    expect(labels(first).at(-1)).toBe("More days");
    const next = await expectUntouched(press(first, "More days"));
    expect(labels(next)).toEqual(["Fri 18 Jan", "Mon 21 Jan", "Tue 22 Jan"]);
    for (const page of ["2", "99", "-1", "x"]) expect(labels(await expectUntouched(tapOf("move", m.id, page)))).toEqual(labels(first));
  });

  it("shows 10 tiffins in one list", async () => {
    const m = await customer(weekdays(10).map((date) => ({ date })));
    const r = await send(tapOf("move", m.id));
    expect(labels(r)).toHaveLength(10);
    expect(labels(r)).not.toContain("More days");
    expect(labels(await send(tapOf("move", m.id, "1")))).toEqual(labels(r));
  });

  it("pages the days to move to, within Meta's limits", async () => {
    await h.db.update(s.app).set({ moveWindowDays: 30 });
    const m = await customer();
    const offered = (await targets(m, "2030-01-08")).length;
    let r = await expectUntouched(press(await send(tapOf("move", m.id)), "Tue 8 Jan"));
    expect(r.body).toBe("To which day?");
    const seen: string[] = [];
    for (let i = 0; i < 10; i++) {
      expect(() => toMetaMessage(PHONE, r, "1")).not.toThrow();
      seen.push(...labels(r).filter((l) => l !== "More days"));
      if (!labels(r).includes("More days")) break;
      r = await expectUntouched(press(r, "More days"));
    }
    expect(seen).toHaveLength(offered);
    expect(new Set(seen).size).toBe(offered);
  });

  it("notes paused days, several tiffins and another delivery day", async () => {
    const m = await customer([{ date: "2030-01-09", status: "paused" }, { date: "2030-01-10" }, WEEKEND]);
    await extraTiffin(m.id, "2030-01-10");
    const r = await send(tapOf("move", m.id));
    expect(r.kind === "list" && r.rows.map((x) => x.note)).toEqual(["Paused", "2 tiffins", undefined, "Arrives Fri 11 Jan"]);
    const to = await send(press(r, "Wed 9 Jan"));
    const note = (title: string) => to.kind === "list" && to.rows.find((x) => x.title === title)?.note;
    expect(note("Mon 7 Jan")).toBeUndefined();
    expect(note("Thu 10 Jan")).toBe("With another delivery");
    expect(note("Sat 12 Jan")).toBe("Arrives Fri 11 Jan, with another delivery");
  });

  it("answers with a normal message when there is nothing to move, or no free day", async () => {
    const none = await customer([{ date: "2030-01-07", cutoffAt: NOW }]);
    const r = await expectUntouched(tapOf("move", none.id));
    expect(r).toMatchObject({ kind: "buttons", body: "There are no tiffins you can move right now." });
    await h.db.update(s.deliveries).set({ cutoffAt: NOW + HOUR });
    for (let i = 0; i < 12; i++) await holiday(none.order.organizationId, new Date(NOW + i * DAY).toISOString().slice(0, 10));
    const full = await expectUntouched(press(await send(tapOf("move", none.id)), "Mon 7 Jan"));
    expect(full).toMatchObject({ kind: "buttons", body: "There is no free day to move Mon 7 Jan to right now." });
    expect(labels(full)).toEqual(["Move a tiffin", "Menu"]);
  });

  it("names the plan at every step only when there are several", async () => {
    const m = await customer();
    expect((await ask(m, "Wed 9 Jan", "Thu 10 Jan")).body).not.toContain("Plan:");
    await secondPlan(h.db, m.order, [{ date: "2030-01-20" }]);
    const list = await send(tapOf("move", m.id));
    const to = await send(press(list, "Wed 9 Jan"));
    const question = await send(press(to, "Thu 10 Jan"));
    for (const r of [list, to, question, await send(press(question, "Move"))]) expect(r.body).toMatch(/^Plan: Size \(Plan\)/);
  });

  it("explains trials and locked plans instead", async () => {
    const m = await customer();
    const refused = async (line: string) => {
      for (const a of ["move", "from", "to", "confirm"] as const) expect((await expectUntouched(tapOf(a, m.id, "x"))).body).toContain(line);
    };
    await h.db.update(s.orders).set({ trialLength: 2 });
    await refused("A trial can't be paused or moved");
    await h.db.update(s.orders).set({ trialLength: null });
    await h.db.insert(s.payments).values({ orderId: m.id, organizationId: m.order.organizationId, amount: "200.00", method: "etransfer", status: "pending_verification" } as never);
    await refused("once we confirm your payment");
  });
});

describe("moving", () => {
  it("asks first, then moves once and records WhatsApp", async () => {
    const m = await customer();
    const question = await ask(m, "Wed 9 Jan", "Sat 12 Jan");
    expect(question.body).toBe("Move Wed 9 Jan to Sat 12 Jan?\nIt arrives Fri 11 Jan, with Saturday's menu.");
    expect(labels(question)).toEqual(["Move", "Cancel"]);
    const confirm = press(question, "Move");
    expect(confirm.kind === "tap" && confirm.id.length).toBeLessThan(110);

    expect((await expectUntouched(press(question, "Cancel"))).body).toContain("Your next tiffin is");
    const hk = hooks();
    let atStart: unknown;
    hk.applying.mockImplementation(async () => { atStart = await going(m.id); });
    const r = await send(confirm, {}, hk);
    expect(hk.applying).toHaveBeenCalledTimes(1);
    expect(atStart).toMatchObject({ "2030-01-09": "2030-01-09" });
    expect(r.body).toBe("Moved Wed 9 Jan to Sat 12 Jan.\nIt arrives Fri 11 Jan.");
    expect(labels(r)).toEqual(["Move another", "Menu"]);
    expect(await going(m.id)).toEqual({ "2030-01-07": "2030-01-07", "2030-01-08": "2030-01-08", "2030-01-11": "2030-01-12" });
    expect(await h.db.select().from(s.deliveryMoves)).toHaveLength(1);
    expect(new Set((await h.db.select().from(s.orderActivities)).map((a) => `${a.source} ${a.createdBy}`))).toEqual(new Set([`whatsapp ${m.userId}`]));
  });

  it("says when it joins another delivery, before and after", async () => {
    const m = await customer([{ date: "2030-01-08" }, { date: "2030-01-09" }, { date: "2030-01-11" }]);
    const question = await ask(m, "Tue 8 Jan", "Sat 12 Jan");
    expect(question.body).toContain("It arrives Fri 11 Jan together with another delivery");
    expect((await send(press(question, "Move"))).body).toBe("Moved Tue 8 Jan to Sat 12 Jan.\nIt arrives Fri 11 Jan together with another delivery.");
    expect((await ask(m, "Wed 9 Jan", "Fri 11 Jan")).body).toContain("It arrives together with another delivery");
  });

  it("asks again when the tiffin would now join a delivery the question did not mention", async () => {
    const m = await customer();
    const first = await ask(m, "Tue 8 Jan", "Thu 10 Jan");
    const second = await ask(m, "Wed 9 Jan", "Thu 10 Jan");
    for (const q of [first, second]) expect(q.body).toContain("It arrives that day");
    await send(press(first, "Move"), { now: NOW + 1 });

    const again = await expectUntouched(press(second, "Move"), { now: NOW + 2 });
    expect(again.body).toBe("Move Wed 9 Jan to Thu 10 Jan?\nIt arrives together with another delivery, with Thursday's menu.");
    expect(labels(again)).toEqual(["Move", "Cancel"]);
    expect((await send(press(again, "Move"), { now: NOW + 3 })).body).toBe("Moved Wed 9 Jan to Thu 10 Jan.\nIt arrives together with another delivery.");
    expect(await going(m.id)).toEqual({ "2030-01-07": "2030-01-07", "2030-01-10": "2030-01-10" });
  });

  it("asks again when the tiffin would now arrive on another day", async () => {
    const m = await customer();
    const question = await ask(m, "Wed 9 Jan", "Sat 12 Jan");
    const { extra } = readActionId((press(question, "Move") as { id: string }).id)!;
    expect(extra).toContain("2030-01-11");
    const again = await expectUntouched(tapOf("confirm", m.id, extra.replace("2030-01-11", "2030-01-10")));
    expect(again.body).toBe(question.body);
  });

  it("claims no other delivery on a day whose own tiffin had left, or on its own delivery", async () => {
    const m = await customer([{ date: "2030-01-08" }, { date: "2030-01-09" }, WEEKEND]);
    await send(press(await ask(m, "Tue 8 Jan", "Thu 10 Jan"), "Move"), { now: NOW + 1 });
    const back = await send(press(await ask(m, "Wed 9 Jan", "Tue 8 Jan"), "Move"), { now: NOW + 2 });
    expect(back.body).toBe("Moved Wed 9 Jan to Tue 8 Jan.");
    const same = await ask(m, "Fri 11 Jan", "Sun 13 Jan");
    expect(same.body).toContain("It still arrives Fri 11 Jan, with Sunday's menu.");
    expect((await send(press(same, "Move"))).body).toBe("Moved Fri 11 Jan to Sun 13 Jan.\nIt still arrives Fri 11 Jan.");
    expect(await going(m.id)).toMatchObject({ "2030-01-08": "2030-01-08", "2030-01-11": "2030-01-12+2030-01-13" });
  });

  it("moves one of a day's two tiffins and keeps offering the other, and an old Move button moves no more", async () => {
    const m = await customer();
    await extraTiffin(m.id, "2030-01-09");
    const question = await ask(m, "Wed 9 Jan", "Thu 10 Jan");
    const rival = await ask(m, "Wed 9 Jan", "Fri 11 Jan");
    expect(question.body).toContain("This moves 1 of the 2 tiffins for Wed 9 Jan.");
    await send(press(question, "Move"));
    expect(await going(m.id)).toMatchObject({ "2030-01-09": "2030-01-09", "2030-01-10": "2030-01-10" });
    // Both days are still offered, so only the state the question was asked in tells these taps from a new choice.
    expect(await sources(m)).toContain("2030-01-09");
    for (const old of [question, rival]) {
      const again = await expectUntouched(press(old, "Move"));
      expect(again.body).toBe(CHANGED);
      expect(labels(again)).toEqual(["Move a tiffin", "Menu"]);
    }
    const last = await ask(m, "Wed 9 Jan", "Thu 10 Jan");
    expect(last.body).not.toContain("This moves");
    await send(press(last, "Move"), { now: NOW + 1 });
    expect(await going(m.id)).not.toHaveProperty("2030-01-09");
  });

  it("changes nothing on an old Move button after the day's only tiffin moved", async () => {
    const m = await customer();
    const question = await ask(m, "Wed 9 Jan", "Thu 10 Jan");
    await send(press(question, "Move"), { now: NOW + 1 });
    const again = await expectUntouched(press(question, "Move"), { now: NOW + 2 });
    expect(again.body).toBe(CHANGED);
    expect(labels(again)).toEqual(["Move a tiffin", "Menu"]);
  });

  it("counts a household's tiffins as the website does", async () => {
    const m = await customer([{ date: "2030-01-09", units: 2 }]);
    await h.db.update(s.orders).set({ persons: 2 });
    expect((await ask(m, "Wed 9 Jan", "Thu 10 Jan")).body).toContain("This moves all 2 tiffins for Wed 9 Jan.");
  });

  it("moves a paused day, which cannot be resumed afterwards", async () => {
    const m = await customer([{ date: "2030-01-08" }, { date: "2030-01-09", status: "paused" }]);
    await pausedOn(m.order, ["2030-01-09"]);
    expect((await send(press(await ask(m, "Wed 9 Jan", "Fri 11 Jan"), "Move"))).body).toBe("Moved Wed 9 Jan to Fri 11 Jan.");
    expect((await send(tapOf("resume", m.id))).body).toContain("no paused days");
    expect(await sources(m)).toEqual(["2030-01-08", "2030-01-11"]);
  });

  it("follows Resume's pointer to a paused day past its cutoff all the way", async () => {
    const m = await customer([{ date: "2029-12-12", status: "paused" }, { date: "2030-01-08" }]);
    await pausedOn(m.order, ["2029-12-12"]);
    const pointed = await send(tapOf("resume", m.id));
    expect(pointed.body).toContain("can only be moved");
    const question = await send(press(await send(press(await send(press(pointed, "Move a tiffin")), "Wed 12 Dec")), "Wed 9 Jan"));
    expect((await send(press(question, "Move"))).body).toBe("Moved Wed 12 Dec to Wed 9 Jan.");
    expect(await going(m.id)).toEqual({ "2030-01-08": "2030-01-08", "2030-01-09": "2030-01-09" });
  });
});

describe("refusals and untrusted taps", () => {
  it("changes nothing when the day closed after the question", async () => {
    const m = await customer();
    const question = await ask(m, "Wed 9 Jan", "Mon 7 Jan");
    const r = await expectUntouched(press(question, "Move"), { now: NOW + 7 * HOUR });
    expect(r.body).toBe(GONE);
    expect(labels(r)).toEqual(["Another day", "Menu"]);
    expect((await expectUntouched(press(r, "Another day"))).body).toBe("To which day?");
  });

  it("changes nothing when the tiffin's own cutoff passed after the question", async () => {
    const m = await customer();
    const question = await ask(m, "Mon 7 Jan", "Thu 10 Jan");
    expect((await expectUntouched(press(question, "Move"), { now: NOW + 7 * HOUR })).body).toBe(CHANGED);
  });

  it("gives the server's refusal in our own words", async () => {
    const m = await customer();
    const question = await ask(m, "Wed 9 Jan", "Thu 10 Jan");
    const before = await everything();
    const r = await send(press(question, "Move"), { calendar: testDeps({ otherOn: { "2030-01-10": "2030-01-10" } }) });
    expect(r.body).toBe("Nothing was changed. Another plan of yours already delivers on that day. Choose another day.");
    expect(labels(r)).toEqual(["Move a tiffin", "Menu"]);
    expect(await everything()).toBe(before);
  });

  it("lets any other failure surface", async () => {
    const m = await customer();
    const question = await ask(m, "Wed 9 Jan", "Thu 10 Jan");
    const broken = { ...testDeps(), moveEnv: async () => { throw new Error("D1 is down"); } };
    await expect(send(press(question, "Move"), { calendar: broken })).rejects.toThrow("D1 is down");
  });

  it("does nothing for tampered, foreign or old taps", async () => {
    const m = await customer();
    const stranger = await seedPlan(h.db, WEEK, "Ravi");
    const own = (await rows(m.id))[2]!;
    const theirs = (await rows(stranger.order.id))[2]!;
    for (const [action, extra, said] of [
      ["from", "", GONE], ["confirm", "junk", CHANGED],
      ["from", `${theirs.id}+2030-01-09`, GONE], ["to", `${own.id}+2030-01-08+2030-01-10`, GONE], ["confirm", `${theirs.id}+2030-01-09+2030-01-10`, CHANGED],
      ["to", `${own.id}+2030-01-09`, GONE], ["to", `${own.id}+2030-01-09+2030-01-09`, GONE], ["confirm", `${own.id}+2030-01-09+2031-01-10`, GONE],
    ] as const) expect((await expectUntouched(tapOf(action, m.id, extra))).body, `${action} ${extra}`).toBe(said);
    expect((await expectUntouched(tapOf("confirm", m.id, `${own.id}+2030-01-09+2030-01-10`))).body).toBe(CHANGED);
    expect((await expectUntouched(tapOf("confirm", stranger.order.id, `${theirs.id}+2030-01-09+2030-01-10`))).body).toContain("Hi");
    const question = await ask(m, "Wed 9 Jan", "Thu 10 Jan");
    const confirm = readActionId((press(question, "Move") as { id: string }).id)!;
    expect((await expectUntouched(tapOf("confirm", m.id, confirm.extra, NOW - DAY))).body).toContain("Hi");
  });
});

describe("a repeated message", () => {
  it("moves once, whether the reply failed or was sent, and a second tap moves nothing", async () => {
    const m = await customer();
    await extraTiffin(m.id, "2030-01-09");
    // The person's lease runs on the real clock.
    const at = Date.now() + 5;
    const confirm = { ...press(await ask(m, "Wed 9 Jan", "Thu 10 Jan"), "Move"), at } as Incoming & { kind: "tap" };
    const real = readActionId(confirm.id)!;
    const tap = { ...confirm, id: actionId("confirm", real.orderId, at, real.extra) };
    const handle = vi.fn((msg: Incoming, hk: Parameters<typeof route>[2]) => route(h.db, msg, hk, deps({ now: at })));
    const out = vi.fn(async (_to: string, _r: Reply) => ({ sentId: "wamid.out" })).mockRejectedValueOnce(new Error("Meta is down"));
    const run = (msg: Incoming) => processMessage(h.db, msg, { handle, send: out, off: false });
    await expect(run(tap)).rejects.toThrow("Meta is down");
    const after = await everything();
    expect(await run(tap)).toBe("done");
    expect(await run(tap)).toBe("duplicate");
    expect(handle).toHaveBeenCalledTimes(1);
    expect(out.mock.calls[1]![1].body).toBe("Moved Wed 9 Jan to Thu 10 Jan.");
    expect(await run({ ...tap, messageId: "wamid.second-tap" })).toBe("done");
    expect(out.mock.calls[2]![1].body).toBe(CHANGED);
    expect(await everything()).toBe(after);
    expect(await h.db.select().from(s.deliveryMoves)).toHaveLength(1);
  });
});
