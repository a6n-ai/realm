// Handing the shared number back to the team, through the real webhook and menu: only Meta is faked.
import { createHmac } from "node:crypto";
import { inspect } from "node:util";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyB64 } from "@foundry/commons/secret-box";

const logged = vi.hoisted(() => [] as unknown[]);
vi.mock("@foundry/commons/logger", () => {
  const log = (...args: unknown[]) => void logged.push(args);
  return { createLogger: () => ({ error: log, warn: log, info: log, debug: log }) };
});

import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { manageHref, saveService, serviceStatus, setServiceOn } from "../config.d1";
import { handleWhatsAppWebhook } from "../process.d1";
import { isOpen } from "../session.d1";
import { seedPlan } from "./fixture";

const MIN = 60_000;
const ID = "CA.111";
const PHONE = "16475550142";
const PHONE_NUMBER_ID = "1065403";
const APP_SECRET = "app-secret-value";
const PRIVATE = "my private words";
const HANDOVER = `Our team will reply here. Send "manage" any time to see your tiffins again.`;
const MENU = "Your next tiffin is";
const EMAILED = "we've emailed a code";

let h: Awaited<ReturnType<typeof openD1>>;
const saved = { key: process.env.INTEGRATIONS_ENCRYPTION_KEY, auth: process.env.BETTER_AUTH_SECRET };
beforeAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = generateKeyB64();
  process.env.BETTER_AUTH_SECRET = "test-secret-".repeat(4);
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ ...APP_DEFAULTS } as never);
});
afterAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = saved.key;
  process.env.BETTER_AUTH_SECRET = saved.auth;
  bindDbForTests(null);
  await h.close();
});

// The real time, moved forward by hand: leases are kept on the database's clock, so a far-off date would sweep a held one away.
let clock = Date.now();
let n = 0;
/** Everything Meta was asked to send. */
const sent: { id: string; to: string; body: string; buttons: { id: string; title: string }[]; rows: { id: string; title: string }[] }[] = [];

beforeEach(async () => {
  for (const t of [s.whatsappSessions, s.whatsappMessages, s.whatsappCodes, s.whatsappLinks, s.runtimeLeases, s.relayOutbox, s.otpThrottle]) await h.db.delete(t);
  await h.db.update(s.app).set({ integrationsConfig: { whatsapp: { installed: true } }, supportHours: null } as never);
  await saveService(h.db, { e164: "+1 647 244 9813", phoneNumberId: PHONE_NUMBER_ID, formId: "778899", accessToken: "EAAG-access-token", appSecret: APP_SECRET, verifyToken: "verify-token-value" });
  await setServiceOn(h.db, true, async () => ({ ok: true }));
  clock = Date.now();
  sent.length = 0;
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args));
});
afterEach(() => vi.restoreAllMocks());

const meta: typeof fetch = async (_url, init) => {
  const { to, recipient, text, interactive } = JSON.parse(init!.body as string);
  const id = `wamid.out${++n}`;
  sent.push({
    id,
    to: to ?? recipient,
    body: text?.body ?? interactive.body.text,
    buttons: interactive?.action.buttons?.map((b: { reply: { id: string; title: string } }) => b.reply) ?? [],
    rows: interactive?.action.sections?.[0].rows ?? [],
  });
  return Response.json({ messages: [{ id }] });
};

const seconds = () => String(Math.floor(clock / 1000));
const change = (field: string, value: object) => ({ field, value: { metadata: { phone_number_id: PHONE_NUMBER_ID }, ...value } });
const incoming = (said: string | { tap: string }) => ({
  from: PHONE,
  from_user_id: ID,
  id: `wamid.in${++n}`,
  timestamp: seconds(),
  ...(typeof said === "string" ? { type: "text", text: { body: said } } : { type: "interactive", interactive: { button_reply: { id: said.tap } } }),
});
const fromCustomer = (said: string | { tap: string }) => change("messages", { messages: [incoming(said)] });
const fromTeam = (id = `wamid.team${++n}`, body = PRIVATE) =>
  change("smb_message_echoes", { message_echoes: [{ from: "16472449813", to: PHONE, to_user_id: ID, id, timestamp: seconds(), type: "text", text: { body } }] });

async function post(changes: object[], f: typeof fetch = meta) {
  const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes }] });
  return handleWhatsAppWebhook(raw, `sha256=${createHmac("sha256", APP_SECRET).update(raw).digest("hex")}`, undefined, f, clock);
}
/** A minute later the customer writes; returns what was sent back, if anything. */
async function says(said: string | { tap: string }) {
  clock += MIN;
  const before = sent.length;
  expect(await post([fromCustomer(said)])).toEqual({ status: 200 });
  expect(sent.length - before).toBeLessThanOrEqual(1);
  return sent[before];
}
async function teamSays(id?: string, body?: string) {
  clock += MIN;
  expect(await post([fromTeam(id, body)])).toEqual({ status: 200 });
}
const tapped = (reply: (typeof sent)[number] | undefined, title: string) => {
  const found = [...(reply?.buttons ?? []), ...(reply?.rows ?? [])].find((b) => b.title === title);
  expect(found, `a "${title}" choice`).toBeDefined();
  return { tap: found!.id };
};

async function customer() {
  // Only one account may hold the number, or matching by phone finds nobody.
  await h.db.update(s.users).set({ phone: null });
  const plan = await seedPlan(h.db, [{ date: new Date(clock + 5 * 86_400_000).toISOString().slice(0, 10) }]);
  await h.db.update(s.users).set({ phone: `+${PHONE}` }).where(eq(s.users.id, plan.userId));
  return plan;
}
async function linkedCustomer() {
  const { userId } = await customer();
  await h.db.insert(s.whatsappLinks).values({ waUserId: ID, userId, phone: PHONE });
}
/** Opens the menu and asks for a code; returns the code from the mail. */
async function awaitingCode() {
  await customer();
  const hello = await says("manage");
  expect((await says(tapped(hello, "Send code")))!.body).toContain(EMAILED);
  const [mail] = await h.db.select().from(s.relayOutbox);
  return (mail!.payload as { vars: { otp: string } }).vars.otp;
}
const codeRows = () => h.db.select().from(s.whatsappCodes);
const messageRows = () => h.db.select().from(s.whatsappMessages);

describe("Talk to us", () => {
  it("linked: the team takes over, and the next text gets no reply", async () => {
    await linkedCustomer();
    const menu = await says("manage");
    const more = await says(tapped(menu, "More"));
    const reply = await says(tapped(more, "Talk to us"));
    expect(reply!.body).toBe(HANDOVER);
    expect(await isOpen(h.db, [ID, PHONE], clock)).toBe(false);
    const rows = (await messageRows()).length;
    expect(await says("is my tiffin late?")).toBeUndefined();
    expect(await messageRows()).toHaveLength(rows);
  });

  it("not linked: the same, and no code step is started", async () => {
    const hello = await says("manage");
    const reply = await says(tapped(hello, "Talk to us"));
    expect(reply!.body).toBe(HANDOVER);
    expect(await says("do you deliver to Brampton?")).toBeUndefined();
    expect(await codeRows()).toEqual([]);
  });

  it("says the support hours when they are set", async () => {
    const day = { open: "09:00", close: "17:00" };
    await h.db.update(s.app).set({ supportHours: { days: [null, day, day, day, day, day, { open: "10:30", close: "14:00" }], replyWithinHours: 2 } } as never);
    const hello = await says("manage");
    const reply = await says(tapped(hello, "Talk to us"));
    expect(reply!.body).toMatch(/^Our team will reply here\. Send "manage" any time to see your tiffins again\.\nSupport hours: Mon – Fri 9 am – 5 pm · Sat 10:30 am – 2 pm · Sun Closed \([^)]+\)\.$/);
    expect(reply!.body.length).toBeLessThanOrEqual(1024);
  });

  it('after it, "manage" opens the menu again, already linked', async () => {
    await linkedCustomer();
    const menu = await says("manage");
    await says(tapped(await says(tapped(menu, "More")), "Talk to us"));
    const again = await says("manage");
    expect(again!.body).toContain(MENU);
    expect(again!.buttons.map((b) => b.title)).toContain("More");
    expect((await says("hello"))!.body).toContain(MENU);
  });

  it("our handover reply echoed back is neither a customer message nor a team reply", async () => {
    await linkedCustomer();
    const menu = await says("manage");
    const reply = await says(tapped(await says(tapped(menu, "More")), "Talk to us"));
    const rows = (await messageRows()).length;
    const count = sent.length;
    await teamSays(reply!.id, reply!.body);
    expect(sent).toHaveLength(count);
    expect(await messageRows()).toHaveLength(rows);
    expect(await isOpen(h.db, [ID, PHONE], clock)).toBe(false);
    // Arriving after the customer came back, it must not close the menu again.
    await says("manage");
    await teamSays(reply!.id, reply!.body);
    expect((await says("hello"))!.body).toContain(MENU);
  });
});

describe("a team reply while a code is awaited", () => {
  it("closes the menu: the digits get no reply and are not counted or kept", async () => {
    const code = await awaitingCode();
    await teamSays();
    const [codes, rows] = [await codeRows(), await messageRows()];
    expect(await says(code)).toBeUndefined();
    expect(await says("000000")).toBeUndefined();
    expect(await codeRows()).toEqual(codes);
    expect(codes).toMatchObject([{ attempts: 0 }]);
    expect(await messageRows()).toEqual(rows);
    expect(await h.db.select().from(s.whatsappLinks)).toEqual([]);
    expect(JSON.stringify(rows)).not.toContain(code);
    expect(inspect(logged, { depth: null })).not.toContain(code);
  });

  it('"manage" returns to the code step, and the code still works', async () => {
    const code = await awaitingCode();
    await teamSays();
    expect((await says("manage"))!.body).toContain("Type the 6-digit code");
    expect((await says(code))!.body).toContain("Connected.");
    expect(await h.db.select().from(s.whatsappLinks)).toHaveLength(1);
  });

  it("the code stops working when it expires", async () => {
    const code = await awaitingCode();
    await teamSays();
    clock += 10 * MIN;
    expect((await says("manage"))!.body).toContain("connect your account");
    expect((await says(code))!.body).toContain("That code has expired");
    expect(await h.db.select().from(s.whatsappLinks)).toEqual([]);
  });
});

it("handles a customer message and a team reply in one body", async () => {
  await linkedCustomer();
  clock += MIN;
  const message = fromCustomer("manage");
  clock += MIN;
  expect(await post([fromTeam(), message])).toEqual({ status: 200 });
  expect(sent.map((r) => r.body)).toEqual([expect.stringContaining(MENU)]);
  expect(await isOpen(h.db, [ID, PHONE], clock)).toBe(false);
  expect(await says("thank you")).toBeUndefined();
});

it("a disconnect notice turns the switch off and hides the manage link", async () => {
  expect(await manageHref(h.db)).not.toBeNull();
  clock += MIN;
  expect(await post([{ field: "account_update", value: { event: "PARTNER_REMOVED" } }])).toEqual({ status: 200 });
  expect(await serviceStatus(h.db)).toMatchObject({ on: false, disconnected: "PARTNER_REMOVED" });
  expect(await manageHref(h.db)).toBeNull();
  expect(sent).toEqual([]);
});

it("creates no ticket, and logs no message text, number or code", async () => {
  const code = await awaitingCode();
  const wrong = code === "000000" ? "111111" : "000000";
  const fails: typeof fetch = async () => Response.json({ error: { code: 131047, message: `${PRIVATE} ${PHONE} ${code}` } }, { status: 400 });
  clock += MIN;
  expect(await post([fromCustomer(wrong)], fails)).toEqual({ status: 500 });
  clock += MIN;
  expect(await post([fromCustomer(PRIVATE)], async () => { throw new TypeError(`could not send ${PRIVATE} to ${PHONE}`); })).toEqual({ status: 500 });
  await teamSays();
  await says(code);
  await says("manage");
  const connected = await says(code);
  await says(PRIVATE);
  await says(tapped(await says(tapped(connected, "More")), "Talk to us"));
  await teamSays();

  expect(await h.db.select().from(s.tickets)).toEqual([]);
  expect(await h.db.select().from(s.ticketMessages)).toEqual([]);
  // The two failed sends are logged, so the capture works.
  expect(logged).toHaveLength(2);
  const log = inspect(logged, { depth: null });
  for (const secret of [PRIVATE, PHONE, ID, code, wrong, "Our team", "wamid"]) expect(log, secret).not.toContain(secret);
});
