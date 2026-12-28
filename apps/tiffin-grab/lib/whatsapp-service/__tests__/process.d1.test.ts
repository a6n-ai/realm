import { createHmac } from "node:crypto";
import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError, ValidationError } from "@foundry/commons";
import { generateKeyB64 } from "@foundry/commons/secret-box";

const logged = vi.hoisted(() => [] as unknown[]);
vi.mock("@foundry/commons/logger", () => {
  const log = (...args: unknown[]) => void logged.push(args);
  return { createLogger: () => ({ error: log, warn: log, info: log, debug: log }) };
});

import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { GET, POST } from "@/app/api/webhooks/whatsapp/route";
import { saveService, serviceState, serviceStatus, setServiceOn } from "../config.d1";
import type { Incoming } from "../incoming";
import { handleWhatsAppWebhook, processMessage, type Handler, type ProcessDeps } from "../process.d1";
import { actionId, readActionId, type Reply } from "../replies";
import { isOpen, onTeamReply } from "../session.d1";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ID = "CA.111";
const PHONE = "16475550142";
const MENU: Reply = { kind: "text", body: "the menu" };
const SECRETS = { accessToken: "EAAG-access-token", appSecret: "app-secret-value", verifyToken: "verify-token-value" };
const TABLES = [s.whatsappSessions, s.whatsappMessages, s.whatsappCodes, s.whatsappLinks, s.runtimeLeases];

let h: Awaited<ReturnType<typeof openD1>>;
const savedKey = process.env.INTEGRATIONS_ENCRYPTION_KEY;
beforeAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = generateKeyB64();
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ ...APP_DEFAULTS } as never);
});
afterAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = savedKey;
  bindDbForTests(null);
  await h.close();
});
beforeEach(async () => {
  logged.length = 0;
  for (const t of TABLES) await h.db.delete(t);
});

let n = 0;
type Said = string | { tap: string } | "voice";
function message(said: Said, over: Partial<Incoming> = {}): Incoming {
  const base = { messageId: `wamid.in${++n}`, waUserId: ID, phone: PHONE as string | null, at: Date.now() };
  const what = typeof said === "object" ? { kind: "tap", id: said.tap } : said === "voice" ? { kind: "other" } : { kind: "text", text: said };
  return { ...base, ...what, ...over } as Incoming;
}
function deps(over: Partial<ProcessDeps> = {}) {
  const handle = vi.fn<Handler>(over.handle ?? (async () => MENU));
  const send = vi.fn<ProcessDeps["send"]>(over.send ?? (async () => ({ sentId: `wamid.out${++n}` })));
  return { off: false, ...over, handle, send };
}
const rows = () => h.db.select().from(s.whatsappMessages);
async function expectNoTrace() {
  for (const t of [s.whatsappSessions, s.whatsappMessages, s.whatsappCodes, s.runtimeLeases]) expect(await h.db.select().from(t)).toEqual([]);
}
const bodyOf = (send: { mock: { calls: unknown[][] } }, i = 0) => (send.mock.calls[i]![1] as Reply).body;

describe("silence", () => {
  it("a lead gets nothing", async () => {
    const d = deps();
    for (const said of ["Hi", "menu", "voice"]) expect(await processMessage(h.db, message(said), d), said).toBe("ignored");
    expect(d.send).not.toHaveBeenCalled();
    expect(d.handle).not.toHaveBeenCalled();
    expect(await h.db.select().from(s.whatsappLinks)).toEqual([]);
    await expectNoTrace();
  });

  it("a linked customer talking to the team gets nothing", async () => {
    const userId = (await seedOrder(h.db, "active")).order.userId!;
    await h.db.insert(s.whatsappLinks).values({ waUserId: ID, userId, phone: PHONE });
    const d = deps();
    for (const said of ["Hi", "menu", "voice"]) expect(await processMessage(h.db, message(said), d), said).toBe("ignored");
    expect(d.send).not.toHaveBeenCalled();
    expect(d.handle).not.toHaveBeenCalled();
    await expectNoTrace();
  });

  it("the menu closes after 30 quiet minutes", async () => {
    const t0 = Date.now();
    const at = (min: number) => ({ now: t0 + min * MIN });
    expect(await processMessage(h.db, message("manage"), deps(at(0)))).toBe("done");
    expect(await processMessage(h.db, message("hello"), deps(at(29)))).toBe("done");
    expect(await processMessage(h.db, message("hello"), deps(at(29 + 31)))).toBe("ignored");
  });

  it("a team reply closes the menu", async () => {
    const d = deps();
    await processMessage(h.db, message("manage"), d);
    await onTeamReply(h.db, { waUserId: ID, messageId: "wamid.team", at: Date.now() });
    expect(await processMessage(h.db, message("thanks"), d)).toBe("ignored");
    expect(await processMessage(h.db, message("manage"), d)).toBe("done");
    expect(await processMessage(h.db, message("thanks"), d)).toBe("done");
  });

  it("our own reply echoed while it is being sent does not close it, by either identifier", async () => {
    for (const waUserId of [ID, PHONE]) {
      let echo: Promise<void> | undefined;
      const sentId = `wamid.echo${++n}`;
      const send = async () => {
        echo = onTeamReply(h.db, { waUserId, messageId: sentId, at: Date.now() });
        await new Promise((r) => setTimeout(r, 200));
        return { sentId };
      };
      await processMessage(h.db, message("manage"), deps({ send }));
      await echo;
      expect(await isOpen(h.db, [ID, PHONE]), waUserId).toBe(true);
    }
  });

  it("endMenu closes it before the reply is sent", async () => {
    let openWhileSending: boolean | undefined;
    const d = deps({
      handle: async (_m, hooks) => { hooks.endMenu(); return MENU; },
      send: async () => { openWhileSending = await isOpen(h.db, ID); return { sentId: "wamid.end" }; },
    });
    await processMessage(h.db, message("manage"), d);
    expect(openWhileSending).toBe(false);
    expect(await isOpen(h.db, ID)).toBe(false);
  });

  it("ignores a message sent more than 24 hours ago, even a recorded one", async () => {
    const m = message("manage", { at: Date.now() - DAY - MIN });
    expect(await processMessage(h.db, m, deps())).toBe("ignored");
    await expectNoTrace();
    const late = message("manage");
    await expect(processMessage(h.db, late, deps({ send: async () => { throw new Error("down"); } }))).rejects.toThrow();
    const d = deps({ now: Date.now() + DAY + MIN });
    expect(await processMessage(h.db, late, d)).toBe("ignored");
    expect(d.send).not.toHaveBeenCalled();
  });
});

describe("late and out of order", () => {
  const T = Math.floor(Date.now() / 1000) * 1000 - 10 * MIN;
  const said = (what: Said, at: number) => message(what, { at });
  const reply = (at: number) => onTeamReply(h.db, { waUserId: ID, phone: PHONE, messageId: "wamid.team", at });
  const snapshot = async () => JSON.stringify([await h.db.select().from(s.whatsappSessions), await rows(), await h.db.select().from(s.runtimeLeases)]);

  it("a start message or tap from before a team reply does not reopen the menu, and leaves no trace", async () => {
    const d = deps();
    await processMessage(h.db, said("manage", T), d);
    await reply(T + 5000);
    const before = await snapshot();
    expect(await processMessage(h.db, said("manage", T + 4000), d)).toBe("ignored");
    expect(await processMessage(h.db, said({ tap: actionId("menu", null, T) }, T + 4000), d)).toBe("ignored");
    expect(await snapshot()).toBe(before);
    expect(d.handle).toHaveBeenCalledTimes(1);
    expect(await processMessage(h.db, said("manage", T + 5000), d)).toBe("done");
    expect(await isOpen(h.db, [ID, PHONE])).toBe(true);
  });

  it("switched off, it gets no pointer either", async () => {
    await processMessage(h.db, said("manage", T), deps());
    await reply(T + 5000);
    const d = deps({ off: true });
    expect(await processMessage(h.db, said("manage", T + 4000), d)).toBe("ignored");
    expect(d.send).not.toHaveBeenCalled();
  });

  it("a private message from before the menu opened stays unread", async () => {
    const d = deps();
    const early = said("is my neighbour home?", T - 1000);
    expect(await processMessage(h.db, early, d)).toBe("ignored");
    await processMessage(h.db, said("manage", T), d);
    const before = await snapshot();
    expect(await processMessage(h.db, early, d)).toBe("ignored");
    expect(await snapshot()).toBe(before);
    expect(await processMessage(h.db, said("same second", T), d)).toBe("done");
    // Extending did not move the opening time.
    expect(await processMessage(h.db, said("later", T + 9000), d)).toBe("done");
    expect(await processMessage(h.db, said("between", T + 3000), d)).toBe("done");
  });

  it("a late team echo leaves a menu opened after that reply", async () => {
    await processMessage(h.db, said("manage", T), deps());
    await reply(T - 1000);
    expect(await isOpen(h.db, [ID, PHONE])).toBe(true);
    await reply(T);
    expect(await isOpen(h.db, [ID, PHONE])).toBe(false);
  });

  it("endMenu closes at that message's time, and its retry leaves a menu opened since", async () => {
    const goodbye = deps({ handle: async (_m, hooks) => { hooks.endMenu(); return MENU; } });
    await processMessage(h.db, said("manage", T), goodbye);
    expect(await h.db.select().from(s.whatsappSessions)).toMatchObject([{ closedAt: T }, { closedAt: T }]);
    goodbye.send.mockRejectedValueOnce(new Error("down"));
    const m = said("manage", T + 1000);
    await expect(processMessage(h.db, m, goodbye)).rejects.toThrow();
    await reply(T + 2000);
    await processMessage(h.db, said("manage", T + 3000), deps());
    expect(await processMessage(h.db, m, goodbye)).toBe("done");
    expect(await isOpen(h.db, [ID, PHONE])).toBe(true);
  });
});

describe("once", () => {
  it("a repeated message changes nothing", async () => {
    const d = deps();
    const m = message("manage");
    expect(await processMessage(h.db, m, d)).toBe("done");
    expect(await processMessage(h.db, m, d)).toBe("duplicate");
    expect(d.handle).toHaveBeenCalledTimes(1);
    expect(d.send).toHaveBeenCalledTimes(1);
    expect(await rows()).toMatchObject([{ status: "done", reply: null, sentId: expect.stringContaining("wamid.out") }]);
  });

  it("the same message delivered twice at once is handled once", async () => {
    const d = deps();
    const m = message("manage");
    expect((await Promise.all([processMessage(h.db, m, d), processMessage(h.db, m, d)])).sort()).toEqual(["done", "duplicate"]);
    expect(d.handle).toHaveBeenCalledTimes(1);
  });

  it("a failed last reply has already closed the menu, and is resent without redoing the change", async () => {
    const d = deps({ handle: vi.fn<Handler>(async (_m, hooks) => { await hooks.applying(); hooks.endMenu(); return MENU; }) });
    d.send.mockRejectedValueOnce(new Error("Meta is down"));
    const m = message("manage");
    await expect(processMessage(h.db, m, d)).rejects.toThrow("Meta is down");
    expect(await rows()).toMatchObject([{ status: "applied" }]);
    expect(await isOpen(h.db, ID)).toBe(false);
    // What the customer writes to the team meanwhile is not ours.
    expect(await processMessage(h.db, message("is my tiffin late?"), d)).toBe("ignored");
    expect(await rows()).toHaveLength(1);
    expect(await processMessage(h.db, m, d)).toBe("done");
    expect(d.send.mock.calls).toEqual([[PHONE, MENU], [PHONE, MENU]]);
    expect(d.handle).toHaveBeenCalledTimes(1);
    expect(await isOpen(h.db, ID)).toBe(false);
  });

  it("a recorded message is finished even if the menu closed since", async () => {
    await processMessage(h.db, message("manage"), deps());
    const m = message("pause please");
    await expect(processMessage(h.db, m, deps({ send: async () => { throw new Error("down"); } }))).rejects.toThrow();
    await onTeamReply(h.db, { waUserId: ID, messageId: "wamid.team", at: Date.now() });
    expect(await processMessage(h.db, m, deps())).toBe("done");
    expect(await isOpen(h.db, ID)).toBe(false);
  });

  it("a crash before any change runs again", async () => {
    const handle = vi.fn<Handler>(async () => MENU).mockRejectedValueOnce(new Error("crash"));
    const d = deps({ handle });
    const m = message("manage");
    await expect(processMessage(h.db, m, d)).rejects.toThrow("crash");
    expect(await processMessage(h.db, m, d)).toBe("done");
    expect(handle).toHaveBeenCalledTimes(2);
  });

  it("a crash mid-change is never replayed", async () => {
    const handle = vi.fn<Handler>(async (_m, hooks) => { await hooks.applying(); throw new Error("crash"); });
    const d = deps({ handle });
    const m = message("manage");
    await expect(processMessage(h.db, m, d)).rejects.toThrow("crash");
    expect(await processMessage(h.db, m, d)).toBe("done");
    expect(handle).toHaveBeenCalledTimes(1);
    expect(d.send.mock.calls[0]![1]).toMatchObject({
      kind: "buttons",
      body: "I couldn't confirm that change. Please check your plan before trying again.",
      buttons: [{ label: "Menu" }],
    });
  });

  it("a stalled run whose turn passed to a retry cannot start its change", async () => {
    let wake!: () => void;
    const stalled = new Promise<void>((r) => { wake = r; });
    const change = vi.fn();
    let started!: () => void;
    const running = new Promise<void>((r) => { started = r; });
    const m = message("manage");
    const first = processMessage(h.db, m, deps({ handle: async (_m, hooks) => { started(); await stalled; await hooks.applying(); change(); return MENU; } }));
    const failed = expect(first).rejects.toThrow();
    await running;
    await h.db.delete(s.runtimeLeases); // the lease lapsed
    expect(await processMessage(h.db, m, deps({ handle: async (_m, hooks) => { await hooks.applying(); change(); return MENU; } }))).toBe("done");
    wake();
    await failed;
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("a refusal becomes a reply with a Menu button, even after applying()", async () => {
    for (const error of [new ValidationError("Too late to pause Friday."), new NotFoundError("Plan not found")]) {
      const d = deps({ handle: async (_m, hooks) => { await hooks.applying(); throw error; } });
      expect(await processMessage(h.db, message("manage"), d)).toBe("done");
      const reply = d.send.mock.calls[0]![1];
      expect(reply).toMatchObject({ kind: "buttons", body: error.message, buttons: [{ label: "Menu" }] });
      expect(readActionId((reply as Extract<Reply, { kind: "buttons" }>).buttons[0]!.id)).toMatchObject({ action: "menu", orderId: null });
    }
  });

  it("two messages from one person run one after the other", async () => {
    const spans: [number, number][] = [];
    const handle: Handler = async () => {
      const start = Date.now();
      await new Promise((r) => setTimeout(r, 150));
      spans.push([start, Date.now()]);
      return MENU;
    };
    // The second one carries only the phone number.
    await Promise.all([processMessage(h.db, message("manage"), deps({ handle })), processMessage(h.db, message("manage", { waUserId: PHONE }), deps({ handle }))]);
    expect(spans).toHaveLength(2);
    expect(spans[1]![0]).toBeGreaterThanOrEqual(spans[0]![1]);
  });

  it("sends to the user ID when there is no phone number", async () => {
    const d = deps();
    await processMessage(h.db, message("manage", { phone: null }), d);
    expect(d.send.mock.calls[0]![0]).toBe(ID);
  });
});

describe("limits", () => {
  it("stops after 30 replies in 24 hours", async () => {
    const d = deps();
    for (let i = 1; i <= 30; i++) expect(await processMessage(h.db, message("manage"), d)).toBe("done");
    expect(d.handle).toHaveBeenCalledTimes(30);
    expect(await processMessage(h.db, message("manage"), d)).toBe("done");
    expect(d.handle).toHaveBeenCalledTimes(30);
    expect(bodyOf(d.send, 30)).toContain("/me/deliveries");
    expect(await processMessage(h.db, message("manage"), d)).toBe("capped");
    expect(d.send).toHaveBeenCalledTimes(31);
    expect(await rows()).toHaveLength(31);
    expect(await processMessage(h.db, message("manage", { waUserId: "CA.222", phone: null }), d)).toBe("done");
    expect(await processMessage(h.db, message("manage", { at: Date.now() + DAY }), { ...d, now: Date.now() + DAY + MIN })).toBe("done");
    expect(d.handle).toHaveBeenCalledTimes(32);
  });

  it("switched off: one website pointer a day, only when asked, and no handler call", async () => {
    const d = deps({ off: true });
    for (const said of ["Hi", "menu", "voice"]) expect(await processMessage(h.db, message(said), d), said).toBe("ignored");
    await expectNoTrace();
    expect(await processMessage(h.db, message("manage"), d)).toBe("done");
    expect(bodyOf(d.send)).toContain("/me/deliveries");
    expect(await processMessage(h.db, message("hello"), d)).toBe("ignored");
    expect(await processMessage(h.db, message("manage"), d)).toBe("capped");
    expect(d.send).toHaveBeenCalledTimes(1);
    expect(d.handle).not.toHaveBeenCalled();
    expect(await h.db.select().from(s.whatsappSessions)).toEqual([]);
    const next = Date.now() + DAY + MIN;
    expect(await processMessage(h.db, message("manage", { at: next }), { ...d, now: next })).toBe("done");
  });

  it("switched off mid-menu: the pointer still goes out once, and a failed message ends with it", async () => {
    const m = message("manage");
    await expect(processMessage(h.db, m, deps({ handle: async () => { throw new Error("crash"); } }))).rejects.toThrow();
    const d = deps({ off: true });
    expect(await processMessage(h.db, message("hello"), d)).toBe("ignored");
    expect(await processMessage(h.db, m, d)).toBe("done");
    expect(bodyOf(d.send)).toContain("/me/deliveries");
    expect(await processMessage(h.db, message("manage"), d)).toBe("capped");
    expect(d.handle).not.toHaveBeenCalled();
  });

  it("rows older than 30 days are deleted on the next write", async () => {
    const old = Date.now() - 31 * DAY;
    await h.db.insert(s.whatsappMessages).values([
      { messageId: "wamid.old", waUserId: "CA.9", kind: "text", status: "done", receivedAt: old },
      { messageId: "wamid.recent", waUserId: "CA.9", kind: "text", status: "done", receivedAt: old + 2 * DAY },
    ]);
    await h.db.insert(s.whatsappSessions).values({ waUserId: "CA.9", openUntil: old, openedAt: old, createdAt: old });
    await h.db.delete(s.whatsappCodes);
    await h.db.insert(s.whatsappCodes).values([
      { waUserId: "CA.9", waitingFor: "code", expiresAt: old },
      { waUserId: "CA.recent", waitingFor: "code", expiresAt: old + 2 * DAY },
    ]);
    await processMessage(h.db, message("Hi"), deps());
    expect(await rows()).toHaveLength(2);
    expect(await h.db.select().from(s.whatsappCodes)).toHaveLength(2);
    await processMessage(h.db, message("manage", { phone: null }), deps());
    expect((await rows()).map((r) => r.messageId)).not.toContain("wamid.old");
    expect(await rows()).toHaveLength(2);
    expect((await h.db.select().from(s.whatsappSessions)).map((r) => r.waUserId)).toEqual([ID]);
    expect((await h.db.select().from(s.whatsappCodes)).map((r) => r.waUserId)).toEqual(["CA.recent"]);
  });

  it("a fresh close mark survives on an old session row", async () => {
    const old = Date.now() - 31 * DAY;
    const closedAt = Date.now() - MIN;
    await h.db.insert(s.whatsappSessions).values({ waUserId: ID, openUntil: 0, openedAt: old, closedAt, createdAt: old });
    await processMessage(h.db, message("manage", { waUserId: "CA.222", phone: null }), deps());
    expect(await h.db.select().from(s.whatsappSessions)).toHaveLength(2);
    expect(await processMessage(h.db, message("manage", { at: closedAt - 1000 }), deps())).toBe("ignored");
  });

  it("deletes a person's lease row after 30 days, and no other or held lease", async () => {
    const old = Date.now() - 31 * DAY;
    const lease = (key: string, over = {}) => ({ key, holder: null, expiresAt: null, updatedAt: old, ...over });
    await h.db.insert(s.runtimeLeases).values([
      lease("wa:CA.9"),
      lease("wa:CA.crashed", { holder: "gone", expiresAt: old }),
      lease("wa:CA.held", { holder: "busy", expiresAt: Date.now() + MIN }),
      lease("wa:CA.recent", { updatedAt: Date.now() - DAY }),
      lease("order:ord_1"),
      lease("wallet"),
      lease("w"),
    ]);
    await processMessage(h.db, message("manage", { phone: null }), deps());
    expect((await h.db.select().from(s.runtimeLeases)).map((r) => r.key).sort()).toEqual(["order:ord_1", "w", `wa:${ID}`, "wa:CA.held", "wa:CA.recent", "wallet"].sort());
  });
});

describe("the webhook", () => {
  const PRIVATE = "my private words";
  const sign = (raw: string) => `sha256=${createHmac("sha256", SECRETS.appSecret).update(raw).digest("hex")}`;
  const body = (field: string, value: object) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field, value: { metadata: { phone_number_id: "1065403" }, ...value } }] }] });
  const incoming = (text: string, id = `wamid.in${++n}`, user = ID) => ({ from: PHONE, from_user_id: user, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } });
  const texts = (...messages: object[]) => body("messages", { messages });
  const echo = () => body("smb_message_echoes", { message_echoes: [{ from: "16472449813", to: PHONE, to_user_id: ID, id: "wamid.team", type: "text", text: { body: PRIVATE } }] });
  const meta = () => vi.fn<typeof fetch>(async () => Response.json({ messages: [{ id: `wamid.out${++n}` }] }));
  const post = (raw: string, handle?: Handler, f: typeof fetch = meta(), signature: string | null = sign(raw)) => handleWhatsAppWebhook(raw, signature, handle, f);

  beforeEach(async () => {
    await h.db.update(s.app).set({ integrationsConfig: { whatsapp: { installed: true } } } as never);
    await saveService(h.db, { e164: "+1 647 244 9813", phoneNumberId: "1065403", formId: "778899", ...SECRETS });
    await setServiceOn(h.db, true, async () => ({ ok: true }));
  });

  it("refuses what it cannot trust, without calling the handler", async () => {
    const handle = vi.fn<Handler>(async () => MENU);
    const f = meta();
    for (const raw of [texts(incoming("manage")), echo()]) {
      for (const signature of [null, "", "sha256=00", sign(`${raw} `)]) expect(await post(raw, handle, f, signature)).toEqual({ status: 401 });
    }
    expect(await post("{nope", handle, f)).toEqual({ status: 400 });
    const raw = texts(incoming("manage"));
    const saved = (await h.db.select({ cfg: s.app.integrationsConfig }).from(s.app))[0]!.cfg as { whatsappService: object };
    await h.db.update(s.app).set({ integrationsConfig: { ...saved, whatsappService: { ...saved.whatsappService, appSecret: null } } } as never);
    expect(await post(raw, handle, f)).toEqual({ status: 503 });
    await h.db.update(s.app).set({ integrationsConfig: {} } as never);
    expect((await serviceState(h.db)).state).toBe("unset");
    expect(await post(raw, handle, f)).toEqual({ status: 503 });
    expect(handle).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
    await expectNoTrace();
  });

  it("answers someone who asks, through Meta, and stays silent for the rest", async () => {
    const f = meta();
    expect(await post(texts(incoming(PRIVATE)), undefined, f)).toEqual({ status: 200 });
    expect(f).not.toHaveBeenCalled();
    await expectNoTrace();
    expect(logged).toEqual([]);
    expect(await post(texts(incoming("Manage my tiffins")), undefined, f)).toEqual({ status: 200 });
    expect(JSON.parse(f.mock.calls[0]![1]!.body as string)).toMatchObject({ to: PHONE, type: "interactive", interactive: { body: { text: expect.stringContaining("connect your account") } } });
    expect(await post(echo(), undefined, f)).toEqual({ status: 200 });
    expect(await isOpen(h.db, [ID, PHONE])).toBe(false);
  });

  it("one failure does not stop the others, answers 500, and logs nothing private", async () => {
    const [bad, good] = [incoming("manage", "wamid.bad", "CA.bad"), incoming("manage", "wamid.good", "CA.good")];
    const { from: _a, ...badOnly } = bad;
    const { from: _b, ...goodOnly } = good;
    const raw = texts(badOnly, goodOnly);
    let broken = true;
    const handle = vi.fn<Handler>(async (m) => {
      if (broken && m.waUserId === "CA.bad") throw Object.assign(new Error(`Failed query: ${PRIVATE} ${m.waUserId}`), { params: [PRIVATE] });
      return MENU;
    });
    expect(await post(raw, handle)).toEqual({ status: 500 });
    expect(handle).toHaveBeenCalledTimes(2);
    expect(logged).toHaveLength(1);
    for (const secret of [PRIVATE, "CA.bad", PHONE, "wamid", ...Object.values(SECRETS)]) expect(inspect(logged, { depth: null })).not.toContain(secret);
    broken = false;
    expect(await post(raw, handle)).toEqual({ status: 200 });
    expect(handle.mock.calls.map(([m]) => m.messageId)).toEqual(["wamid.bad", "wamid.good", "wamid.bad"]);
  });

  it("a failed send answers 500 and Meta's retry sends the same reply", async () => {
    const handle = vi.fn<Handler>(async () => MENU);
    const raw = texts(incoming("manage"));
    expect(await post(raw, handle, async () => Response.json({ error: { code: 1 } }, { status: 500 }))).toEqual({ status: 500 });
    const f = meta();
    expect(await post(raw, handle, f)).toEqual({ status: 200 });
    expect(handle).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("handles a body in time order, the team reply last in the same second", async () => {
    const t = Math.floor(Date.now() / 1000) - 60;
    const mixed = (replyAt: number | undefined) =>
      JSON.stringify({ entry: [{ changes: [
        { field: "smb_message_echoes", value: { metadata: { phone_number_id: "1065403" }, message_echoes: [{ to: PHONE, to_user_id: ID, id: `wamid.team${++n}`, timestamp: replyAt && String(replyAt) }] } },
        { field: "messages", value: { metadata: { phone_number_id: "1065403" }, messages: [{ ...incoming("later"), timestamp: String(t + 2) }, { ...incoming("manage"), timestamp: String(t) }] } },
      ] }] });
    for (const [replyAt, open, handled] of [[t - 1, true, 2], [t, false, 1], [t + 2, false, 2], [undefined, false, 2]] as const) {
      for (const table of TABLES) await h.db.delete(table);
      const handle = vi.fn<Handler>(async () => MENU);
      expect(await post(mixed(replyAt), handle)).toEqual({ status: 200 });
      expect(handle.mock.calls.length, String(replyAt)).toBe(handled);
      expect(await isOpen(h.db, [ID, PHONE]), String(replyAt)).toBe(open);
    }
  });

  it("logs a failed send by status and code only", async () => {
    const timeout = async () => { throw new DOMException(`sending to ${PHONE}`, "TimeoutError"); };
    const refused = async () => Response.json({ error: { code: 131047, message: `${PRIVATE} ${PHONE}` } }, { status: 400 });
    for (const [f, fields] of [[refused, { status: 400, code: 131047 }], [timeout, { status: "timeout", code: null }]] as const) {
      logged.length = 0;
      expect(await post(texts(incoming("manage")), async () => ({ kind: "text", body: PRIVATE }), f)).toEqual({ status: 500 });
      expect(logged).toEqual([[{ step: "message", error: "WhatsAppSendError", ...fields }, "whatsapp webhook step failed"]]);
    }
  });

  it("a disconnect turns the switch off", async () => {
    expect(await post(body("account_update", { event: "PARTNER_REMOVED" }))).toEqual({ status: 200 });
    expect(await serviceStatus(h.db)).toMatchObject({ on: false, disconnected: "PARTNER_REMOVED" });
  });

  it("the route answers Meta's challenge only with the saved verify token", async () => {
    const get = (token: string) => GET(new Request(`https://x.test/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=4242`));
    const ok = await get(SECRETS.verifyToken);
    expect([ok.status, await ok.text()]).toEqual([200, "4242"]);
    expect((await get("wrong")).status).toBe(403);
    const raw = texts(incoming("Hi"));
    const send = (signature: string) => POST(new Request("https://x.test/api/webhooks/whatsapp", { method: "POST", body: raw, headers: { "x-hub-signature-256": signature } }));
    expect((await send(sign(raw))).status).toBe(200);
    expect((await send("sha256=00")).status).toBe(401);
    await h.db.update(s.app).set({ integrationsConfig: {} } as never);
    expect((await get(SECRETS.verifyToken)).status).toBe(503);
  });
});
