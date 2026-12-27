import { describe, expect, it } from "vitest";
import { asksForMenu, parseWebhook, type Incoming } from "../incoming";
import { actionId } from "../replies";

const NOW = Date.UTC(2026, 11, 28, 12);
const HOUR = 3_600_000;
const PHONE_ID = "106540352242922";
const BSUID = "US.13491208655302741918";
const NOTHING = { messages: [], teamReplies: [], disconnected: null };
const metadata = { display_phone_number: "15550783881", phone_number_id: PHONE_ID };

const body = (field: string, value: object) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field, value }] }] });
const from = { from: "16505551234", from_user_id: BSUID, id: "wamid.1", timestamp: String(NOW / 1000) };
const base = { messageId: "wamid.1", waUserId: BSUID, phone: "16505551234", at: NOW };
const parse = (message: object) => parseWebhook(body("messages", { metadata, messages: [message] }), PHONE_ID).messages;
const interactive = (value: object) => parse({ ...from, type: "interactive", interactive: value });

describe("parseWebhook", () => {
  it("reads text, taps and the form", () => {
    expect(parse({ ...from, type: "text", text: { body: "Hi" } })).toEqual([{ ...base, kind: "text", text: "Hi" }]);
    expect(interactive({ type: "button_reply", button_reply: { id: "b1", title: "Menu" } })).toEqual([{ ...base, kind: "tap", id: "b1" }]);
    expect(interactive({ type: "list_reply", list_reply: { id: "r1", title: "Row" } })).toEqual([{ ...base, kind: "tap", id: "r1" }]);
    const response_json = JSON.stringify({ flow_token: "tok", days: ["2026-12-30", "2027-01-01+2027-01-02"] });
    expect(interactive({ type: "nfm_reply", nfm_reply: { name: "flow", body: "Sent", response_json } })).toEqual([
      { ...base, kind: "form", token: "tok", days: ["2026-12-30", "2027-01-01+2027-01-02"] },
    ]);
  });

  it("calls everything else 'other'", () => {
    expect(parse({ ...from, type: "audio", audio: { id: "9" } })).toEqual([{ ...base, kind: "other" }]);
    for (const response_json of ["{nope", "null", "[]", "{}", '{"flow_token":"t","days":"2026-12-30"}', '{"flow_token":"t","days":[1]}', 7]) {
      expect(interactive({ type: "nfm_reply", nfm_reply: { response_json } }), String(response_json)).toEqual([{ ...base, kind: "other" }]);
    }
  });

  it("knows a person by either identifier", () => {
    const { from_user_id: _u, ...phoneOnly } = from;
    const { from: _f, ...idOnly } = from;
    expect(parse({ ...phoneOnly, from: "+16505551234", type: "audio" })).toEqual([{ ...base, waUserId: "16505551234", kind: "other" }]);
    expect(parse({ ...idOnly, type: "audio" })).toEqual([{ ...base, phone: null, kind: "other" }]);
    expect(parse({ id: "wamid.1", timestamp: "1", type: "audio" })).toEqual([]);
  });

  it("ignores statuses, WhatsApp's own notices, other numbers and other fields", () => {
    const message = { ...from, type: "text", text: { body: "Hi" } };
    expect(parseWebhook(body("messages", { metadata, statuses: [{ id: "wamid.9", status: "read" }] }), PHONE_ID)).toEqual(NOTHING);
    expect(parse({ ...from, type: "system", system: { type: "user_changed_number" } })).toEqual([]);
    expect(parseWebhook(body("messages", { metadata: { phone_number_id: "2" }, messages: [message] }), PHONE_ID)).toEqual(NOTHING);
    expect(parseWebhook(body("messages", { metadata: {}, messages: [message] }), "")).toEqual(NOTHING);
    expect(parseWebhook(body("history", { metadata, history: [{ threads: [{ messages: [message] }] }], messages: [message] }), PHONE_ID)).toEqual(NOTHING);
    expect(parseWebhook(body("smb_app_state_sync", { metadata, state_sync: [{ type: "contact" }] }), PHONE_ID)).toEqual(NOTHING);
    for (const junk of [null, 1, "x", [], {}, { entry: 1 }, { entry: [null, { changes: [null, { field: "messages" }] }] }]) expect(parseWebhook(junk, PHONE_ID)).toEqual(NOTHING);
  });

  it("keeps only IDs from a team reply", () => {
    const echo = { from: "15550783881", id: "wamid.2", timestamp: "1739321024", type: "text", text: { body: "private words" } };
    const read = (to: object, id = PHONE_ID) => parseWebhook(body("smb_message_echoes", { metadata: { phone_number_id: id }, message_echoes: [{ ...echo, ...to }] }), PHONE_ID);
    const both = read({ to: "+16505551234", to_user_id: BSUID });
    expect(both).toEqual({ ...NOTHING, teamReplies: [{ waUserId: BSUID, phone: "16505551234", messageId: "wamid.2", at: 1739321024000 }] });
    expect(JSON.stringify(both)).not.toContain("private");
    expect(read({ to_user_id: BSUID }).teamReplies).toEqual([{ waUserId: BSUID, phone: null, messageId: "wamid.2", at: 1739321024000 }]);
    expect(read({ to: "16505551234" }).teamReplies).toEqual([{ waUserId: "16505551234", phone: "16505551234", messageId: "wamid.2", at: 1739321024000 }]);
    for (const timestamp of [undefined, "0", 0, "soon"]) expect(read({ to_user_id: BSUID, timestamp }).teamReplies, String(timestamp)).toMatchObject([{ messageId: "wamid.2", at: 0 }]);
    expect(read({ to: "16505551234" }, "2")).toEqual(NOTHING);
  });

  it("notices a disconnect", () => {
    const update = (value: object) => parseWebhook(body("account_update", value), PHONE_ID).disconnected;
    expect(update({ event: "ACCOUNT_OFFBOARDED" })).toBe("ACCOUNT_OFFBOARDED");
    expect(update({ event: "PARTNER_REMOVED", disconnection_info: { reason: "SOME_REASON" } })).toBe("PARTNER_REMOVED: SOME_REASON");
    expect(update({ event: "PARTNER_REMOVED", disconnection_info: { reason: "call +1 650" } })).toBe("PARTNER_REMOVED");
    expect(update({ event: "PARTNER_ADDED" })).toBeNull();
  });
});

describe("asksForMenu", () => {
  const text = (t: string): Incoming => ({ ...base, kind: "text", text: t });
  const tap = (id: string): Incoming => ({ ...base, kind: "tap", id });

  it("is true for the start words and our own fresh button or form", () => {
    for (const t of ["Manage my tiffins", " MANAGE! ", "manage   my\ntiffins.", "manage"]) expect(asksForMenu(text(t), NOW), t).toBe(true);
    expect(asksForMenu(tap(actionId("pause", "ord_1", NOW - HOUR)), NOW)).toBe(true);
    expect(asksForMenu({ ...base, kind: "form", token: actionId("pause", "ord_1", NOW - HOUR), days: [] }, NOW)).toBe(true);
  });

  it("is false for anything else", () => {
    for (const t of ["menu", "Hi", "can you manage 5 tiffins?", "", "!"]) expect(asksForMenu(text(t), NOW), t).toBe(false);
    expect(asksForMenu({ ...base, kind: "other" }, NOW)).toBe(false);
    expect(asksForMenu(tap(actionId("menu", null, NOW - 24 * HOUR)), NOW)).toBe(false);
    expect(asksForMenu(tap(actionId("menu", null, NOW + 48 * HOUR)), NOW)).toBe(false);
    expect(asksForMenu(tap("some-partner-button"), NOW)).toBe(false);
    expect(asksForMenu({ ...base, kind: "form", token: "foreign", days: [] }, NOW)).toBe(false);
  });
});
