import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { testDeps } from "@/lib/deliveries/__tests__/calendar-fixture";
import { moveTiffinFor } from "@/lib/deliveries/customer-changes.d1";
import { myTiffinCounts } from "@/lib/deliveries/customer-deliveries.service.d1";
import type { Incoming } from "../incoming";
import { toMetaMessage } from "../meta-api";
import { actionId, readActionId, type Action, type Reply } from "../replies";
import { route, type RouterDeps } from "../router.d1";
import { NOW, seedPlan, secondPlan } from "./fixture";

const WA = "CA.111";
const PHONE = "16475550142";
const EMAIL = "asha@example.com";
const DAY = 86_400_000;
const SITE = "https://example.test";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = "test-secret-".repeat(4);
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ timezone: "UTC", cutoffHour: 18 } as never);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });
beforeEach(async () => {
  for (const t of [s.whatsappLinks, s.whatsappCodes, s.relayOutbox, s.otpThrottle, s.payments, s.deliveries, s.orders, s.users]) await h.db.delete(t);
});

const deps = (): RouterDeps => ({ calendar: d1CalendarDeps(h.db), siteUrl: SITE, timezone: "UTC", hours: null, now: NOW });
const hooks = () => ({ applying: vi.fn(async () => {}), endMenu: vi.fn() });

let n = 0;
type Said = string | { tap: Action; order?: string | null; at?: number; extra?: string } | "voice";
function message(said: Said, over: Partial<{ waUserId: string; phone: string | null }> = {}): Incoming {
  const base = { messageId: `wamid.${++n}`, waUserId: WA, phone: PHONE as string | null, at: NOW, ...over };
  if (said === "voice") return { ...base, kind: "other" };
  if (typeof said === "string") return { ...base, kind: "text", text: said };
  return { ...base, kind: "tap", id: actionId(said.tap, said.order ?? null, said.at ?? NOW, said.extra) };
}
const say = (said: Said, over?: Parameters<typeof message>[1], hk = hooks()) => route(h.db, message(said, over), hk, deps());

const labels = (r: Reply) => (r.kind === "buttons" ? r.buttons.map((b) => b.label) : r.kind === "list" ? r.rows.map((x) => x.title) : []);
const tapped = (r: Reply, label: string) => {
  const id = r.kind === "buttons" ? r.buttons.find((b) => b.label === label)!.id : r.kind === "list" ? r.rows.find((x) => x.title === label)!.id : "";
  const a = readActionId(id)!;
  return { tap: a.action, order: a.orderId, extra: a.extra };
};
const connect = (userId: string) => h.db.insert(s.whatsappLinks).values({ waUserId: WA, userId, phone: PHONE });
const links = () => h.db.select().from(s.whatsappLinks);
async function account() {
  await h.db.insert(s.users).values({ email: EMAIL, name: "Asha", phone: `+${PHONE}`, role: "user" });
}
const mails = () => h.db.select().from(s.relayOutbox);
const otp = async () => ((await mails()).at(-1)!.payload as { vars: { otp: string } }).vars.otp;
const WEEK = [{ date: "2030-01-07", cutoffAt: NOW + 6 * 3_600_000 }, { date: "2030-01-08" }];

describe("not linked", () => {
  it("offers to connect", async () => {
    const r = await say("Manage my tiffins");
    expect(r.body).toContain("connect your account");
    expect(r.body).toContain("New to TiffinGrab?");
    expect(r.body).toContain(`${SITE}/pricing`);
    expect(labels(r)).toEqual(["Send code", "Talk to us"]);
  });

  it("answers Send code the same for a known and an unknown phone", async () => {
    await account();
    const known = await say({ tap: "send_code" });
    const unknown = await say({ tap: "send_code" }, { waUserId: "CA.2", phone: "16475550999" });
    expect(known).toEqual(unknown);
    expect(known.body).toContain("If this number is on a TiffinGrab account");
    expect(known.body).not.toContain("@");
    expect(await mails()).toHaveLength(1);
  });

  it("asks for the email at once when Meta gives no number", async () => {
    await account();
    const r = await say("manage", { phone: null });
    expect(r.body).toContain("email");
    expect(labels(r)).toEqual(["Talk to us"]);
    const sent = await say(EMAIL, { phone: null });
    expect(sent.body).toContain("If that email is on a TiffinGrab account");
    expect(sent).toEqual(await say({ tap: "other_email" }, { waUserId: "CA.2", phone: null }).then(() => say("nobody@example.com", { waUserId: "CA.2", phone: null })));
    expect(await mails()).toHaveLength(1);
  });

  it("links with the code, and a retried code message ends on the menu", async () => {
    await seedPlan(h.db, WEEK, "Asha");
    await h.db.update(s.users).set({ email: EMAIL, phone: `+${PHONE}` });
    await say({ tap: "send_code" });
    const code = await otp();
    const chatter = await say("did it arrive? 12");
    expect(chatter.body).toContain("6-digit code");
    const [row] = await h.db.select().from(s.whatsappCodes);
    expect(row!.attempts).toBe(0);
    const done = await say(`${code.slice(0, 3)} ${code.slice(3)}`);
    expect(done.body).toContain("Connected.");
    expect(await links()).toHaveLength(1);
    const again = await say(code);
    expect(again.body).toContain("Hi Asha!");
    expect(again.body).not.toContain("code");
  });

  it("says when a code is wrong, and when it has expired, the same with or without an account", async () => {
    await account();
    await say({ tap: "send_code" });
    await say({ tap: "send_code" }, { waUserId: "CA.2", phone: "16475550999" });
    const code = await otp();
    const wrong = code === "000000" ? "111111" : "000000";
    const both = async (said: string) => {
      const known = await say(said);
      expect(await say(said, { waUserId: "CA.2", phone: "16475550999" })).toEqual(known);
      return known;
    };
    for (let i = 0; i < 5; i++) {
      const r = await both(wrong);
      expect(r.body).toBe("That code isn't right. Type it again, or get a new code.");
      expect(labels(r)).toEqual(["Use my number", "Use my email", "Talk to us"]);
    }
    expect((await both(wrong)).body).toContain("expired");
    expect((await say(code)).body).toContain("expired");
    expect(await links()).toEqual([]);
  });

  it("offers no number button when Meta gave none", async () => {
    await say(EMAIL, { phone: null });
    await say({ tap: "other_email" }, { phone: null });
    await say(EMAIL, { phone: null });
    expect(labels(await say("123456", { phone: null }))).toEqual(["Use my email", "Talk to us"]);
  });

  it("lets an email-path user who mistypes get a new code by email and connect", async () => {
    await seedPlan(h.db, WEEK, "Asha");
    await h.db.update(s.users).set({ email: EMAIL, phone: null });
    await say({ tap: "other_email" });
    await say(EMAIL);
    const first = await otp();
    const failed = await say(first === "000000" ? "111111" : "000000");
    expect((await say(tapped(failed, "Use my email"))).body).toContain("email address");
    await say(EMAIL);
    expect(await mails()).toHaveLength(2);
    expect((await say(await otp())).body).toContain("Connected.");
    expect(await links()).toHaveLength(1);
  });

  it("treats six digits nobody asked for like any other message", async () => {
    await account();
    const known = await say("123456");
    expect(known.body).toContain("connect your account");
    expect(await say("123456", { waUserId: "CA.2", phone: "16475550999" })).toEqual(known);
    expect((await say("123456", { waUserId: "CA.3", phone: null })).body).toContain("type the email address");
  });

  it("can talk to the team without linking", async () => {
    const hk = hooks();
    const r = await say({ tap: "support" }, undefined, hk);
    expect(r.body).toContain("team will reply");
    expect(hk.endMenu).toHaveBeenCalled();
  });
});

describe("linked", () => {
  it("shows the next delivery, the cutoff and three buttons", async () => {
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    const hk = hooks();
    const r = await say("manage", undefined, hk);
    expect(r.body).toBe("Hi Asha! Your next tiffin is tomorrow, Mon 7 Jan.\nChanges close at 6:00 pm today.");
    expect(labels(r)).toEqual(["Pause days", "Move a tiffin", "More"]);
    expect(hk.applying).not.toHaveBeenCalled();
    expect(hk.endMenu).not.toHaveBeenCalled();
  });

  it("says when the cutoff has passed", async () => {
    const m = await seedPlan(h.db, [{ date: "2030-01-06", cutoffAt: NOW - 1 }]);
    await connect(m.userId);
    expect((await say("manage")).body).toBe("Hi Asha! Your next tiffin is today, Sun 6 Jan.\nChanges for it have closed.");
  });

  it("asks which plan first, remembers it and names it", async () => {
    const m = await seedPlan(h.db, WEEK);
    const other = await secondPlan(h.db, m.order, [{ date: "2030-01-09" }]);
    const [size] = await h.db.select().from(s.mealSizes).where(eq(s.mealSizes.id, m.order.mealSizeId));
    const [large] = await h.db.insert(s.mealSizes).values({ key: `large-${other.id}`, name: "Large", planId: size!.planId, tier: "medium", kcalMin: 1, kcalMax: 2, basePrice: "10.00" } as never).returning();
    await h.db.update(s.orders).set({ mealSizeId: large!.id }).where(eq(s.orders.id, other.id));
    await connect(m.userId);
    const ask = await say("manage");
    expect(ask.kind).toBe("list");
    expect(ask.kind === "list" && ask.rows.map((r) => r.note)).toEqual(["Plan · next: tomorrow, Mon 7 Jan", "Plan · next: Wed 9 Jan"]);
    const second = ask.kind === "list" ? readActionId(ask.rows[1]!.id)! : null;
    expect(second).toMatchObject({ action: "pick", orderId: other.id });
    const menu = await say({ tap: "pick", order: other.id });
    expect(menu.body).toContain("Plan: Large (Plan)\n");
    expect(menu.body).toContain("Wed 9 Jan");
    expect((await links())[0]!.orderId).toBe(other.id);
    expect((await say("hello")).body).toContain("Wed 9 Jan");
    const more = await say(tapped(menu, "More"));
    expect(labels(more)).toEqual(["Resume days", "My plan", "Another plan", "Talk to us", "Open website"]);
    expect(more.body).toContain("Plan: Large (Plan)\n");
    expect((await say(tapped(more, "Another plan"))).kind).toBe("list");
    expect((await say(tapped(more, "Open website"))).body).toContain(`${SITE}/me/deliveries`);
  });

  it("ignores a remembered plan that is no longer running", async () => {
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    await h.db.update(s.whatsappLinks).set({ orderId: "ord_gone" });
    expect((await say("manage")).body).toContain("Mon 7 Jan");
  });

  it("My plan shows the size, diet, status, tiffins left and last delivery", async () => {
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    const r = await say({ tap: "plan", order: m.order.id });
    for (const line of ["Meal size: Size", "Diet: Plan", "Status: Active", "Tiffins left: ", "Last delivery: Tue 8 Jan"]) expect(r.body).toContain(line);
    expect(labels(r)).toEqual(["Menu", "Talk to us"]);
  });

  it("counts tiffins left, and a day can carry two", async () => {
    const m = await seedPlan(h.db, [{ date: "2030-01-04", units: 2 }, { date: "2030-01-07" }]);
    await h.db.update(s.orders).set({ tiffinCount: 6 });
    await h.db.update(s.deliveries).set({ optimoCompletionStatus: "success" }).where(eq(s.deliveries.deliveryDate, "2030-01-04"));
    await connect(m.userId);
    expect((await say({ tap: "plan", order: m.order.id })).body).toContain("Tiffins left: 4\n");
  });

  it("My plan shows the website's last date after the last tiffin moves earlier", async () => {
    const m = await seedPlan(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }, { date: "2030-01-09" }]);
    await connect(m.userId);
    const [last] = await h.db.select().from(s.deliveries).where(eq(s.deliveries.deliveryDate, "2030-01-09"));
    await moveTiffinFor(h.db, { caller: { userId: m.userId, staff: null }, deps: testDeps(), now: NOW }, last!.id, "2030-01-08");
    expect((await myTiffinCounts(h.db, m.userId, m.order.id)).lastDeliveryDate).toBe("2030-01-08");
    expect((await say({ tap: "plan", order: m.order.id })).body).toContain("Last delivery: Tue 8 Jan");
  });

  it("uses the app's timezone near midnight", async () => {
    // Sunday 11:30 pm in Toronto, already Monday in UTC.
    const now = Date.parse("2030-01-07T04:30:00Z");
    const m = await seedPlan(h.db, [{ date: "2030-01-07", cutoffAt: Date.parse("2030-01-07T04:45:00Z") }]);
    await connect(m.userId);
    await h.db.update(s.app).set({ timezone: "America/Toronto" });
    try {
      const r = await route(h.db, { ...message("manage"), at: now }, hooks(), { ...deps(), timezone: "America/Toronto", now });
      expect(r.body).toBe("Hi Asha! Your next tiffin is tomorrow, Mon 7 Jan.\nChanges close at 11:45 pm today.");
    } finally {
      await h.db.update(s.app).set({ timezone: "UTC" });
    }
  });

  it("tells two plans with the same name apart", async () => {
    const m = await seedPlan(h.db, WEEK);
    const other = await secondPlan(h.db, m.order, [{ date: "2030-01-14" }]);
    await connect(m.userId);
    const ask = await say("manage");
    expect(ask.kind === "list" && ask.rows.map((r) => r.note)).toEqual(["Plan · last: Tue 8 Jan", "Plan · last: Mon 14 Jan"]);
    const menu = await say({ tap: "pick", order: other.id });
    expect(menu.body).toContain("Plan: Size (Plan), last delivery Mon 14 Jan\n");
    expect((await say(tapped(menu, "More"))).body).toContain("Plan: Size (Plan), last delivery Mon 14 Jan\n");
  });

  it("an old Another plan tap with one plan left shows the menu", async () => {
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    const r = await say({ tap: "plans", order: m.order.id });
    expect(labels(r)).toEqual(["Pause days", "Move a tiffin", "More"]);
    expect(r.body).not.toContain("more than one");
  });

  it("points to the website for plans past the tenth", async () => {
    const m = await seedPlan(h.db, WEEK);
    for (let i = 0; i < 9; i++) await secondPlan(h.db, m.order, WEEK);
    await connect(m.userId);
    expect((await say("manage")).body).not.toContain(SITE);
    await secondPlan(h.db, m.order, WEEK);
    const r = await say("manage");
    expect(r.kind === "list" && r.rows).toHaveLength(10);
    expect(r.body).toContain(`${SITE}/me/deliveries`);
    expect(() => toMetaMessage(PHONE, r, "1")).not.toThrow();
  });

  it("with no plan, points to the website", async () => {
    await account();
    const [user] = await h.db.select().from(s.users);
    await connect(user!.id);
    const r = await say("manage");
    expect(r.body).toContain(`${SITE}/pricing`);
    expect(labels(r)).toEqual(["Talk to us"]);
  });

  it("with no upcoming delivery, says so and still shows the menu", async () => {
    const m = await seedPlan(h.db, [{ date: "2030-01-07", status: "paused" }]);
    await connect(m.userId);
    const r = await say("manage");
    expect(r.body).toContain("no upcoming delivery");
    expect(labels(r)).toEqual(["Pause days", "Move a tiffin", "More"]);
  });

  it("offers no changes on a website plan, a trial or during payment review", async () => {
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    const shows = async (line: string) => {
      const r = await say("manage");
      expect(r.body).toContain(line);
      expect(labels(r)).toEqual(["More", "Talk to us"]);
      expect(labels(await say(tapped(r, "More")))).toEqual(["My plan", "Talk to us", "Open website"]);
    };
    await h.db.update(s.plans).set({ planType: "healthy" }).where(eq(s.plans.id, m.order.planId));
    await shows(`Manage this plan on the website: ${SITE}/me/deliveries`);
    await h.db.update(s.plans).set({ planType: "tiffin" }).where(eq(s.plans.id, m.order.planId));
    await h.db.update(s.orders).set({ trialLength: 2 });
    await shows("A trial can't be paused or moved");
    await h.db.update(s.orders).set({ trialLength: null });
    await h.db.insert(s.payments).values({ orderId: m.order.id, organizationId: m.order.organizationId, amount: "200.00", method: "etransfer", status: "pending_verification" } as never);
    await shows("once we confirm your payment");
  });

  it("shows the menu for an old action ID or another customer's order", async () => {
    const stranger = await seedPlan(h.db, WEEK, "Ravi");
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    for (const said of [
      { tap: "plan", order: m.order.id, at: NOW - DAY - 1 },
      { tap: "pick", order: stranger.order.id },
      { tap: "plan", order: stranger.order.id },
      { tap: "disconnect", at: NOW - DAY - 1 },
    ] as const) {
      const r = await say(said);
      expect(labels(r), said.tap).toEqual(["Pause days", "Move a tiffin", "More"]);
    }
    expect((await links())[0]!.orderId).toBeNull();
  });

  it("shows the menu for anything else, saying the team is one tap away", async () => {
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    for (const said of ["voice", "when is lunch?"]) expect((await say(said)).body).toContain("Our team is one tap away");
    expect((await say("manage")).body).not.toContain("team");
  });

  it("sends the website pointer for changes not in chat yet, and for forms", async () => {
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    for (const tap of ["pause", "resume", "undo", "move", "from", "to", "confirm"] as const) {
      expect((await say({ tap, order: m.order.id })).body, tap).toContain(`${SITE}/me/deliveries`);
    }
    const form: Incoming = { messageId: "wamid.form", waUserId: WA, phone: PHONE, at: NOW, kind: "form", token: actionId("pause", m.order.id, NOW), days: ["2030-01-08"] };
    expect((await route(h.db, form, hooks(), deps())).body).toContain(`${SITE}/me/deliveries`);
  });

  it("disconnects on request", async () => {
    const m = await seedPlan(h.db, WEEK);
    await connect(m.userId);
    expect((await say(" DISCONNECT. ")).body).toContain("disconnected");
    expect(await links()).toEqual([]);
  });

  it("fits Meta's limits with long names, and formatting characters are dropped", async () => {
    const long = "*Very_long~`name` ".repeat(20);
    const m = await seedPlan(h.db, WEEK, long);
    await h.db.update(s.plans).set({ name: long, tagLabel: long });
    await h.db.update(s.mealSizes).set({ name: long });
    await secondPlan(h.db, m.order, [{ date: "2030-01-09" }]);
    await connect(m.userId);
    const ask = await say("hello");
    const menu = await say({ tap: "pick", order: m.order.id });
    const replies = [ask, menu, await say("hello"), await say(tapped(menu, "More")), await say({ tap: "plan", order: m.order.id })];
    for (const r of replies) {
      expect(() => toMetaMessage(PHONE, r, "1")).not.toThrow();
      expect(JSON.stringify(r)).not.toMatch(/[*~`]|_long/);
    }
  });
});
