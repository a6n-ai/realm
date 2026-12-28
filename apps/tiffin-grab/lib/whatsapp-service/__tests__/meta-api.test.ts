import { describe, expect, it, vi } from "vitest";
import { checkConnection, DAY_SCREEN, sendReply, toMetaMessage } from "../meta-api";
import dayForm from "../day-form.json";
import type { Reply } from "../replies";

const S = { phoneNumberId: "1065403", accessToken: "EAAG-access-token", formId: "778899", e164: "16472449813" };
const TO = "16475550123";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const days = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `2030-01-${String(i + 1).padStart(2, "0")}`, title: `Day ${i + 1}` }));
const dayReply = (n = 2): Reply => ({ kind: "days", body: "Which days?", token: "pause:abc", submit: "Pause days", days: days(n) });
const buttons = (n: number, label = "Go"): Reply => ({ kind: "buttons", body: "Hi", buttons: Array.from({ length: n }, (_, i) => ({ id: `b${i}`, label })) });
const list = (n: number, over: Partial<{ open: string; title: string; note: string }> = {}): Reply => ({
  kind: "list",
  body: "Pick",
  open: over.open ?? "Options",
  rows: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, title: over.title ?? `Row ${i}`, note: over.note })),
});
/** The `interactive` part, as Meta would read it. */
const interactive = (reply: Reply) =>
  toMetaMessage(TO, reply, S.formId).interactive as { type: string; action: { parameters: { flow_action_payload: { screen: string; data: string } }; buttons: unknown[] } };
const long = (n: number) => "x".repeat(n);

describe("toMetaMessage", () => {
  it("sends days as a flow with the choices in the first screen's data", () => {
    expect(toMetaMessage(TO, dayReply(), S.formId)).toMatchObject({ messaging_product: "whatsapp", recipient_type: "individual", to: TO, type: "interactive" });
    const { type, action } = interactive(dayReply());
    expect(type).toBe("flow");
    const p = action.parameters;
    expect(p).toMatchObject({ flow_message_version: "3", flow_id: "778899", flow_token: "pause:abc", flow_cta: "Choose days", flow_action: "navigate" });
    expect(p.flow_action_payload.screen).toBe(DAY_SCREEN);
    expect(JSON.parse(p.flow_action_payload.data)).toEqual({ days: days(2), submit: "Pause days" });
  });

  it("sends buttons, lists and text", () => {
    expect(interactive(buttons(3)).action.buttons[2]).toEqual({ type: "reply", reply: { id: "b2", title: "Go" } });
    expect(interactive(list(1, { note: "Note" })).action).toEqual({ button: "Options", sections: [{ title: "Options", rows: [{ id: "r0", title: "Row 0", description: "Note" }] }] });
    expect(toMetaMessage(TO, { kind: "text", body: "Done" }, S.formId)).toMatchObject({ type: "text", text: { body: "Done" } });
  });

  it("addresses a business-scoped user ID as recipient", () => {
    const m = toMetaMessage("US.13491208655302741918", { kind: "text", body: "Hi" }, S.formId);
    expect(m.recipient).toBe("US.13491208655302741918");
    expect(m).not.toHaveProperty("to");
  });

  it.each<[string, Reply]>([
    ["4 buttons", buttons(4)],
    ["no buttons", buttons(0)],
    ["11 rows", list(11)],
    ["21 days", dayReply(21)],
    ["a button label", buttons(1, long(21))],
    ["a button id", { kind: "buttons", body: "Hi", buttons: [{ id: long(257), label: "Go" }] }],
    ["the list button", list(1, { open: long(21) })],
    ["a row title", list(1, { title: long(25) })],
    ["a row note", list(1, { note: long(73) })],
    ["a row id", { kind: "list", body: "Pick", open: "Go", rows: [{ id: long(201), title: "A" }] }],
    ["a day title", { kind: "days", body: "Hi", token: "t", submit: "Go", days: [{ id: "a", title: long(31) }] }],
    ["the submit label", { kind: "days", body: "Hi", token: "t", submit: long(21), days: days(1) }],
    ["a button body", { kind: "buttons", body: long(1025), buttons: [{ id: "a", label: "A" }] }],
    ["a days body", { kind: "days", body: long(1025), token: "t", submit: "Go", days: days(1) }],
    ["a list body", { kind: "list", body: long(4097), open: "Go", rows: [{ id: "a", title: "A" }] }],
    ["a text body", { kind: "text", body: long(4097) }],
  ])("throws on too many or too long: %s", (_name, reply) => {
    expect(() => toMetaMessage(TO, reply, S.formId)).toThrow();
  });
});

describe("day-form.json", () => {
  const screen = dayForm.screens[0]!;

  it("opens on the screen the sender names and declares exactly the data it sends", () => {
    const { screen: opened, data } = interactive(dayReply()).action.parameters.flow_action_payload;
    const sent = JSON.parse(data);
    expect(dayForm.screens.map((s) => s.id)).toEqual([DAY_SCREEN]);
    expect(opened).toBe(screen.id);
    expect(Object.keys(screen.data).sort()).toEqual(Object.keys(sent).sort());
    expect(Object.keys(screen.data.days.items.properties).sort()).toEqual(Object.keys(sent.days[0]).sort());
    for (const field of Object.values(screen.data)) expect(field.__example__.length).toBeGreaterThan(0);
  });

  it("sends the ticked days back under the name the webhook reads", () => {
    const [choices, footer] = screen.layout.children;
    expect(screen.terminal).toBe(true);
    expect(choices).toMatchObject({ type: "CheckboxGroup", name: "days", required: true, "data-source": "${data.days}" });
    expect(footer).toMatchObject({ type: "Footer", label: "${data.submit}", "on-click-action": { name: "complete", payload: { days: "${form.days}" } } });
  });
});

describe("sendReply", () => {
  it("posts to the phone number with the token and returns the message ID", async () => {
    const f = vi.fn(async () => json({ messages: [{ id: "wamid.OUT" }] }));
    expect(await sendReply(S, TO, { kind: "text", body: "Hi" }, f)).toEqual({ sentId: "wamid.OUT" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v27.0/1065403/messages");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${S.accessToken}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body as string)).toEqual(toMetaMessage(TO, { kind: "text", body: "Hi" }, S.formId));
  });

  it("throws on a non-2xx without the token or the recipient", async () => {
    const f = vi.fn(async () => json({ error: { code: 131030, message: `${TO} not allowed for ${S.accessToken}` } }, 400));
    const error = await sendReply(S, TO, { kind: "text", body: "Hi" }, f).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "WhatsAppSendError", status: 400, code: 131030 });
    const text = `${(error as Error).message} ${(error as Error).stack} ${JSON.stringify(error)}`;
    expect(text).toContain("400");
    expect(text).toContain("131030");
    expect(text).not.toContain(S.accessToken);
    expect(text).not.toContain(TO);
  });

  it.each([
    [new TypeError(`Headers.append: "Bearer ${S.accessToken}" is an invalid header value for ${TO}`), "could not reach Meta"],
    [new DOMException(`timed out sending to ${TO}`, "TimeoutError"), "timed out"],
  ])("replaces a failed request's error, which can hold the token: %s", async (thrown, wording) => {
    const error = (await sendReply(S, TO, { kind: "text", body: "Hi" }, async () => {
      throw thrown;
    }).catch((e: Error) => e)) as Error;
    expect(error.message).toContain(wording);
    expect(error.cause).toBeUndefined();
    const text = `${error.message} ${error.stack} ${JSON.stringify(error)}`;
    expect(text).not.toContain(S.accessToken);
    expect(text).not.toContain(TO);
  });

  it("throws when Meta returns no message ID", async () => {
    await expect(sendReply(S, TO, { kind: "text", body: "Hi" }, async () => json({}))).rejects.toThrow();
  });
});

describe("checkConnection", () => {
  const meta = (form: unknown, phoneStatus = 200, number: string | undefined = "+1 647-244-9813") =>
    vi.fn(async (url: string | URL | Request) =>
      String(url).includes("/778899") ? json(form) : json(phoneStatus === 200 ? { id: "1065403", display_phone_number: number } : { error: { code: 190 } }, phoneStatus),
    );

  it("reads the phone number and a published form", async () => {
    const f = meta({ status: "PUBLISHED" });
    expect(await checkConnection(S, f)).toEqual({ ok: true });
    expect(f.mock.calls.map((c) => String(c[0]))).toEqual([
      "https://graph.facebook.com/v27.0/1065403?fields=display_phone_number",
      "https://graph.facebook.com/v27.0/778899?fields=status",
    ]);
  });

  it.each(["+1 416-555-0100", ""])("fails when the phone number ID is for another number: %j", async (number) => {
    const result = await checkConnection(S, meta({ status: "PUBLISHED" }, 200, number));
    expect(result).toEqual({ ok: false, reason: "This phone number ID belongs to a different number." });
  });

  it("says why it failed, without the token", async () => {
    expect(await checkConnection(S, meta({ status: "DRAFT" }))).toEqual({ ok: false, reason: expect.stringContaining("not published") });
    expect(await checkConnection(S, meta({}, 401))).toEqual({ ok: false, reason: expect.stringContaining("190") });
    const down = await checkConnection(S, async () => {
      throw new Error(`boom ${S.accessToken}`);
    });
    expect(down).toEqual({ ok: false, reason: expect.stringContaining("Could not reach Meta") });
    expect(JSON.stringify(down)).not.toContain(S.accessToken);
  });
});
