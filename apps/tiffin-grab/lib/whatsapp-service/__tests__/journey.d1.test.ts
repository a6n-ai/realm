// The whole customer journey through the real webhook and menu, and the same changes made on the website: only Meta and the web session are faked.
import { createHmac } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyB64 } from "@foundry/commons/secret-box";

const logged = vi.hoisted(() => [] as unknown[]);
const web = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("@foundry/commons/logger", () => {
  const log = (...args: unknown[]) => void logged.push(args);
  return { createLogger: () => ({ error: log, warn: log, info: log, debug: log }) };
});
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => web.session }));

import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { pauseMyDays, releaseMyDays, rescheduleMyDelivery } from "@/lib/deliveries/customer-actions";
import { publicOrigin } from "@/lib/routing/apex";
import { loadCustomerDeliveries } from "@/lib/wire/customer-pages.d1";
import { saveService, setServiceOn } from "../config.d1";
import { handleWhatsAppWebhook } from "../process.d1";
import { seedPlan } from "./fixture";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const ID = "CA.111";
const PHONE = "16475550142";
const PHONE_NUMBER_ID = "1065403";
const FORM_ID = "778899";
const APP_SECRET = "app-secret-value";
const LINK = `${publicOrigin()}/me/deliveries`;

let h: Awaited<ReturnType<typeof openD1>>;
const saved = { key: process.env.INTEGRATIONS_ENCRYPTION_KEY, auth: process.env.BETTER_AUTH_SECRET };
beforeAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = generateKeyB64();
  process.env.BETTER_AUTH_SECRET = "test-secret-".repeat(4);
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ ...APP_DEFAULTS } as never);
  await h.db.insert(s.dishCategories).values({ key: "wknd", label: "Weekend", weekend: true } as never);
});
afterAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = saved.key;
  process.env.BETTER_AUTH_SECRET = saved.auth;
  bindDbForTests(null);
  await h.close();
});

type Choice = { id: string; title: string };
type Sent = { to: string; body: string; choices: Choice[]; form: { id: string; token: string; submit: string; days: Choice[] } | null };

// The real time, moved forward by hand: leases are kept on the database's clock, so a far-off date would sweep a held one away.
let clock = Date.now();
let n = 0;
/** Everything Meta was asked to send. */
const sent: Sent[] = [];

beforeEach(async () => {
  for (const t of [s.whatsappSessions, s.whatsappMessages, s.whatsappCodes, s.whatsappLinks, s.runtimeLeases, s.relayOutbox, s.otpThrottle]) await h.db.delete(t);
  await h.db.update(s.app).set({ integrationsConfig: { whatsapp: { installed: true } } } as never);
  await saveService(h.db, { e164: "+1 647 244 9813", phoneNumberId: PHONE_NUMBER_ID, formId: FORM_ID, accessToken: "EAAG-access-token", appSecret: APP_SECRET, verifyToken: "verify-token-value" });
  await setServiceOn(h.db, true, async () => ({ ok: true }));
  clock = Date.now();
  sent.length = 0;
  logged.length = 0;
  web.session = null;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args));
});
afterEach(() => vi.restoreAllMocks());

const meta: typeof fetch = async (_url, init) => {
  const { to, recipient, text, interactive } = JSON.parse(init!.body as string);
  const flow = interactive?.type === "flow" ? interactive.action.parameters : null;
  sent.push({
    to: to ?? recipient,
    body: text?.body ?? interactive.body.text,
    choices: [...(interactive?.action.buttons?.map((b: { reply: Choice }) => b.reply) ?? []), ...(interactive?.action.sections?.[0].rows ?? [])],
    form: flow && { id: flow.flow_id, token: flow.flow_token, ...JSON.parse(flow.flow_action_payload.data) },
  });
  return Response.json({ messages: [{ id: `wamid.out${++n}` }] });
};

type Said = string | { tap: string } | { form: string; days: string[] };
function content(said: Said) {
  if (typeof said === "string") return { type: "text", text: { body: said } };
  if ("tap" in said) return { type: "interactive", interactive: { type: "button_reply", button_reply: { id: said.tap } } };
  return { type: "interactive", interactive: { type: "nfm_reply", nfm_reply: { name: "flow", body: "Sent", response_json: JSON.stringify({ flow_token: said.form, days: said.days }) } } };
}
/** A minute later Meta reports one thing; returns what was sent back, if anything. */
async function reported(field: string, value: object): Promise<Sent | undefined> {
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field, value: { metadata: { phone_number_id: PHONE_NUMBER_ID }, ...value } }] }] });
  const before = sent.length;
  expect(await handleWhatsAppWebhook(raw, `sha256=${createHmac("sha256", APP_SECRET).update(raw).digest("hex")}`, undefined, meta, clock)).toEqual({ status: 200 });
  expect(sent.length - before).toBeLessThanOrEqual(1);
  return sent[before];
}
const at = () => {
  clock += MIN;
  return { id: `wamid.in${++n}`, timestamp: String(Math.floor(clock / 1000)) };
};
const says = (said: Said) => reported("messages", { messages: [{ from: PHONE, from_user_id: ID, ...at(), ...content(said) }] });
const teamSays = (body: string) => reported("smb_message_echoes", { message_echoes: [{ from: "16472449813", to: PHONE, to_user_id: ID, ...at(), type: "text", text: { body } }] });

/** Presses a button or row that `reply` really offered. */
function tap(reply: Sent | undefined, title: string) {
  const found = reply?.choices.find((c) => c.title === title);
  if (!found) throw new Error(`No "${title}" in: ${reply?.choices.map((c) => c.title).join(", ")}`);
  return says({ tap: found.id });
}
/** Ticks days the form really offered, and sends it back with the token it came with. */
function submit(reply: Sent | undefined, titles: string[]) {
  const days = titles.map((title) => {
    const found = reply?.form?.days.find((d) => d.title === title);
    if (!found) throw new Error(`No "${title}" in: ${reply?.form?.days.map((d) => d.title).join(", ")}`);
    return found.id;
  });
  return says({ form: reply!.form!.token, days });
}

const plus = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
/** A Monday at least three days off, so no cutoff is near and nothing reads "tomorrow". */
const MON = (() => {
  let date = plus(new Date().toISOString().slice(0, 10), 3);
  while (new Date(date).getUTCDay() !== 1) date = plus(date, 1);
  return date;
})();
const [TUE, WED, THU, FRI, SAT, NEXT_MON] = [1, 2, 3, 4, 5, 7].map((d) => plus(MON, d)) as [string, string, string, string, string, string];
const part = (date: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(Date.parse(date));
/** "Mon 7", and "Mon 7 Jan". */
const short = (date: string) => `${part(date, { weekday: "short" })} ${Number(date.slice(8))}`;
const label = (date: string) => `${short(date)} ${part(date, { month: "short" })}`;
const both = (a: string, b: string) => `${a.slice(0, 7) === b.slice(0, 7) ? short(a) : label(a)} and ${label(b)}`;

/** Each delivery of the plan, by day. */
const deliveries = async (orderId: string) =>
  Object.fromEntries((await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, orderId)).orderBy(asc(s.deliveries.deliveryDate))).map((r) => [r.deliveryDate, r.status]));

describe("the whole journey", () => {
  const planRows = async () => JSON.stringify([await h.db.select().from(s.deliveries), await h.db.select().from(s.deliveryMoves), await h.db.select().from(s.subscriptionPauses), await h.db.select().from(s.orderActivities)]);
  const chatRows = async () =>
    JSON.stringify([await h.db.select().from(s.whatsappMessages), await h.db.select().from(s.whatsappSessions), await h.db.select().from(s.whatsappLinks), await h.db.select().from(s.whatsappCodes), await h.db.select().from(s.runtimeLeases)]);
  /** Not our conversation: no reply, no row of any kind and no change. */
  async function silent(said: Said) {
    const before = [await planRows(), await chatRows()];
    expect(await says(said)).toBeUndefined();
    expect([await planRows(), await chatRows()]).toEqual(before);
  }

  it("connects, pauses, undoes, resumes, moves, talks to the team and is switched off", async () => {
    // Only one account may hold the number, or matching by phone finds nobody.
    await h.db.update(s.users).set({ phone: null });
    const { order, userId } = await seedPlan(h.db, [MON, TUE, WED, THU, FRI].map((date) => ({ date })));
    await h.db.update(s.users).set({ phone: `+${PHONE}` }).where(eq(s.users.id, userId));
    const untouched = { [MON]: "scheduled", [TUE]: "scheduled", [WED]: "scheduled", [THU]: "scheduled", [FRI]: "scheduled" };
    const plan = () => deliveries(order.id);
    const menuText = `Hi Asha! Your next tiffin is ${label(MON)}.`;

    await silent("Hi");
    expect(await plan()).toEqual(untouched);

    // Connecting.
    const hello = await says("Manage my tiffins");
    expect(hello).toMatchObject({ to: PHONE, body: expect.stringContaining("connect your account"), choices: [{ title: "Send code" }, { title: "Talk to us" }] });
    expect(await plan()).toEqual(untouched);

    const asked = await tap(hello, "Send code");
    expect(asked!.body).toContain("we've emailed a code");
    const mails = await h.db.select().from(s.relayOutbox);
    expect(mails).toHaveLength(1);
    const code = (mails[0]!.payload as { vars: { otp: string } }).vars.otp;
    expect(JSON.stringify(sent)).not.toContain(code);
    expect(await h.db.select().from(s.whatsappLinks)).toEqual([]);
    expect(await plan()).toEqual(untouched);

    const connected = await says(code);
    expect(connected!.body).toContain(`Connected.\n${menuText}`);
    expect(connected!.choices.map((c) => c.title)).toEqual(["Pause days", "Move a tiffin", "More"]);
    expect(await h.db.select().from(s.whatsappLinks)).toMatchObject([{ waUserId: ID, userId, phone: PHONE }]);
    expect(await plan()).toEqual(untouched);

    // Pausing two days, and undoing it.
    const form = await tap(connected, "Pause days");
    expect(form).toMatchObject({ body: expect.stringContaining("Which days would you like to pause?"), form: { id: FORM_ID, submit: "Pause" } });
    expect(form!.body).toContain(LINK);
    expect(form!.form!.days.map((d) => d.title)).toEqual([MON, TUE, WED, THU, FRI].map(label));
    expect(await plan()).toEqual(untouched);

    const paused = await submit(form, [label(MON), label(TUE)]);
    expect(paused!.body).toBe(`Paused: ${both(MON, TUE)}.`);
    expect(paused!.choices.map((c) => c.title)).toEqual(["Undo", "Menu"]);
    expect(await plan()).toEqual({ ...untouched, [MON]: "paused", [TUE]: "paused" });

    const undone = await tap(paused, "Undo");
    expect(undone!.body).toBe(`Back on: ${both(MON, TUE)}.`);
    expect(await plan()).toEqual(untouched);

    // Pausing one day, and resuming it from the menu.
    const menu = await tap(undone, "Menu");
    expect(menu!.body).toContain(menuText);
    const pausedOne = await submit(await tap(menu, "Pause days"), [label(WED)]);
    expect(pausedOne!.body).toBe(`Paused: ${label(WED)}.`);
    expect(await plan()).toEqual({ ...untouched, [WED]: "paused" });

    const more = await tap(await tap(pausedOne, "Menu"), "More");
    expect(more!.choices.map((c) => c.title)).toEqual(["Resume days", "My plan", "Talk to us", "Open website"]);
    const resumeForm = await tap(more, "Resume days");
    expect(resumeForm!.form).toMatchObject({ submit: "Resume", days: [{ title: label(WED) }] });
    expect(await plan()).toEqual({ ...untouched, [WED]: "paused" });

    const resumed = await submit(resumeForm, [label(WED)]);
    expect(resumed!.body).toBe(`Back on: ${label(WED)}.`);
    expect(await plan()).toEqual(untouched);

    // Moving one tiffin.
    const which = await tap(await tap(resumed, "Menu"), "Move a tiffin");
    expect(which!.body).toBe("Which tiffin?");
    expect(which!.choices.map((c) => c.title)).toEqual([MON, TUE, WED, THU, FRI].map(label));
    const toWhen = await tap(which, label(THU));
    expect(toWhen!.body).toBe("To which day?");
    const question = await tap(toWhen, label(NEXT_MON));
    expect(question!.body).toBe(`Move ${label(THU)} to ${label(NEXT_MON)}?\nIt arrives that day, with Monday's menu.`);
    expect(await plan()).toEqual(untouched);

    const moved = await tap(question, "Move");
    expect(moved!.body).toBe(`Moved ${label(THU)} to ${label(NEXT_MON)}.`);
    const after = { ...untouched, [THU]: "skipped", [NEXT_MON]: "scheduled" };
    expect(await plan()).toEqual(after);

    // To the team, and back.
    const handover = await tap(await tap(await tap(moved, "Menu"), "More"), "Talk to us");
    expect(handover!.body).toBe(`Our team will reply here. Send "manage" any time to see your tiffins again.`);
    await silent("Is my tiffin late?");

    const back = await says("manage");
    expect(back!.body).toContain(menuText);
    expect(await teamSays("It is on its way")).toBeUndefined();
    await silent("Thank you");
    expect(await plan()).toEqual(after);

    // Switched off while the menu is open: it stops at once, then one pointer to the website, and no more that day.
    const last = await says("manage");
    expect(last!.body).toContain(menuText);
    await setServiceOn(h.db, false, async () => ({ ok: true }));
    await silent("Hi");
    const changes = await planRows();
    expect(await says("manage")).toEqual({ to: PHONE, body: `You can manage your tiffins on our website: ${LINK}`, choices: [], form: null });
    const messages = await h.db.select().from(s.whatsappMessages);
    expect(await says("manage")).toBeUndefined();
    expect(await tap(last, "Pause days")).toBeUndefined();
    expect(await h.db.select().from(s.whatsappMessages)).toEqual(messages);
    expect(await planRows()).toBe(changes);

    // Every change is in the order's log as the customer's own, made over WhatsApp.
    const log = await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, order.id));
    expect(log.map((a) => a.type).sort()).toEqual(["paused", "paused", "pool_scheduled", "resumed", "resumed", "skipped"]);
    for (const a of log) expect(a).toMatchObject({ createdBy: userId, source: "whatsapp" });
    expect(await h.db.select().from(s.relayOutbox)).toHaveLength(1);
    expect(logged).toEqual([]);
  });
});

describe("chat and website give the same result", () => {
  type Days = Parameters<typeof seedPlan>[1];
  const WEEK: Days = [MON, TUE, WED].map((date) => ({ date }));
  /** Saturday's tiffin comes with Friday's. */
  const WEEKEND: Days = [{ date: WED }, { date: FRI, covers: [FRI, SAT] }];

  async function plan(days: Days) {
    const { order, userId } = await seedPlan(h.db, days);
    // The meal has a weekend dish, so Saturday and Sunday are days of the plan.
    await h.db.insert(s.mealSizeItems).values({ mealSizeId: order.mealSizeId, planId: order.planId, name: "Sweet", category: "wknd", tuAmount: "1.00" } as never);
    return { order, userId };
  }
  type Plan = Awaited<ReturnType<typeof plan>>;

  async function twins(days: Days) {
    const [site, chat] = [await plan(days), await plan(days)];
    web.session = { user: { id: site.userId, role: "user", platformRole: null }, session: { activeOrganizationId: null } };
    await h.db.insert(s.whatsappLinks).values({ waUserId: ID, userId: chat.userId, phone: PHONE });
    return { site, chat };
  }
  /** What the plan's records say, with each ID as what it stands for. Times of writing are left out; days and cutoffs are not. */
  async function records({ order, userId }: Plan) {
    const rows = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, order.id)).orderBy(asc(s.deliveries.deliveryDate));
    const names = new Map([[order.id, "the order"], [userId, "the customer"], [order.organizationId!, "the client"], ...rows.map((r) => [r.id, `the delivery of ${r.deliveryDate}`] as const)]);
    const plain = (list: Record<string, unknown>[]) =>
      list.map(({ id: _id, publicId: _p, createdAt: _c, updatedAt: _u, source: _s, resumedAt, ...rest }) => ({
        ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, names.get(v as string) ?? v])),
        closed: resumedAt != null,
      }));
    const written = sql`rowid`;
    return {
      deliveries: plain(rows),
      pauses: plain(await h.db.select().from(s.subscriptionPauses).where(eq(s.subscriptionPauses.orderId, order.id)).orderBy(written)),
      activity: plain(await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, order.id)).orderBy(written)),
      extras: plain(await h.db.select().from(s.deliveryExtraTiffins).where(inArray(s.deliveryExtraTiffins.deliveryId, rows.map((r) => r.id))).orderBy(written)),
      moves: plain(await h.db.select().from(s.deliveryMoves).where(eq(s.deliveryMoves.orderId, order.id)).orderBy(written)),
    };
  }
  async function same({ site, chat }: { site: Plan; chat: Plan }) {
    expect(await records(chat)).toEqual(await records(site));
    expect(logged).toEqual([]);
  }
  const sources = async ({ order }: Plan) => [...new Set((await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, order.id))).map((a) => a.source))];

  // As the website's pause and move sheets call them.
  const website = {
    pause: async (p: Plan, days: string[]) => expect(await pauseMyDays(p.order.id, days)).toMatchObject({ ok: true }),
    resume: async (p: Plan, days: string[]) => expect(await releaseMyDays(p.order.id, days)).toMatchObject({ ok: true }),
    async move(p: Plan, from: string, to: string) {
      const rows = await h.db.select().from(s.deliveries).where(eq(s.deliveries.orderId, p.order.id));
      const carrier = rows.find((r) => r.coversDates?.includes(from))!;
      expect(await rescheduleMyDelivery(carrier.id, to, from, 1)).toMatchObject({ ok: true });
    },
  };
  const whatsapp = {
    pause: async (titles: string[]) => submit(await tap(await says("manage"), "Pause days"), titles),
    resume: async (titles: string[]) => submit(await tap(await tap(await says("manage"), "More"), "Resume days"), titles),
    move: async (from: string, to: string) => tap(await tap(await tap(await tap(await says("manage"), "Move a tiffin"), label(from)), label(to)), "Move"),
  };

  it("pausing whole days, then resuming one of them", async () => {
    const plans = await twins(WEEK);
    await same(plans);

    await website.pause(plans.site, [MON, TUE]);
    expect((await whatsapp.pause([label(MON), label(TUE)]))!.body).toContain("Paused:");
    expect(await deliveries(plans.site.order.id)).toEqual({ [MON]: "paused", [TUE]: "paused", [WED]: "scheduled" });
    await same(plans);

    await website.resume(plans.site, [TUE]);
    expect((await whatsapp.resume([label(TUE)]))!.body).toContain("Back on:");
    expect(await deliveries(plans.site.order.id)).toEqual({ [MON]: "paused", [TUE]: "scheduled", [WED]: "scheduled" });
    await same(plans);

    expect(await sources(plans.site)).toEqual([null]);
    expect(await sources(plans.chat)).toEqual(["whatsapp"]);
  });

  it("pausing and resuming a delivery that carries two days", async () => {
    const plans = await twins(WEEKEND);
    await website.pause(plans.site, [FRI, SAT]);
    await whatsapp.pause([label(FRI), label(SAT)]);
    expect(await deliveries(plans.site.order.id)).toEqual({ [WED]: "scheduled", [FRI]: "paused" });
    await same(plans);

    await website.resume(plans.site, [FRI, SAT]);
    await whatsapp.resume([`${label(FRI)} (with ${short(SAT)})`]);
    expect(await deliveries(plans.site.order.id)).toEqual({ [WED]: "scheduled", [FRI]: "scheduled" });
    await same(plans);
  });

  it("pausing one day of a delivery, which adds a day to the end of the plan", async () => {
    const plans = await twins(WEEKEND);
    await website.pause(plans.site, [SAT]);
    expect((await whatsapp.pause([label(SAT)]))!.body).toBe(`Paused and moved to the end of your plan: ${label(SAT)}.`);
    expect(await deliveries(plans.site.order.id)).toEqual({ [WED]: "scheduled", [FRI]: "scheduled", [NEXT_MON]: "scheduled" });
    await same(plans);
  });

  it("a pause that reaches its cutoff on a plan that adds paused days to its end", async () => {
    const plans = await twins(WEEK);
    await h.db.update(s.orders).set({ autoMovePaused: true });
    await website.pause(plans.site, [MON]);
    expect((await whatsapp.pause([label(MON)]))!.body).toContain("Tiffins that stay paused are added to the end of your plan.");
    await same(plans);

    await h.db.update(s.deliveries).set({ cutoffAt: Date.now() - MIN }).where(eq(s.deliveries.deliveryDate, MON));
    await loadCustomerDeliveries(plans.site.userId, {});
    expect((await says("manage"))!.body).toContain(`Your next tiffin is ${label(TUE)}.`);
    expect(await deliveries(plans.site.order.id)).toEqual({ [MON]: "skipped", [TUE]: "scheduled", [WED]: "scheduled", [THU]: "scheduled" });
    await same(plans);
  });

  it("moving a tiffin to a free day, and another onto a delivery", async () => {
    const plans = await twins(WEEK);
    await website.move(plans.site, MON, THU);
    expect((await whatsapp.move(MON, THU))!.body).toBe(`Moved ${label(MON)} to ${label(THU)}.`);
    expect(await deliveries(plans.site.order.id)).toEqual({ [MON]: "skipped", [TUE]: "scheduled", [WED]: "scheduled", [THU]: "scheduled" });
    await same(plans);

    await website.move(plans.site, TUE, WED);
    expect((await whatsapp.move(TUE, WED))!.body).toContain("together with another delivery");
    expect(await deliveries(plans.site.order.id)).toEqual({ [MON]: "skipped", [TUE]: "skipped", [WED]: "scheduled", [THU]: "scheduled" });
    // Wednesday now has two tiffins.
    expect((await records(plans.site)).extras).toMatchObject([{ deliveryId: `the delivery of ${WED}`, eatDate: WED }]);
    await same(plans);

    expect(await sources(plans.site)).toEqual([null]);
    expect(await sources(plans.chat)).toEqual(["whatsapp"]);
  });
});
