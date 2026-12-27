// Turns Meta's webhook body into the few things we act on. Everything else in it (team messages, history, contacts) is never read.
import { MANAGE_TEXT, readActionId } from "./replies";

/** `waUserId` is Meta's business-scoped user ID, or the phone number when Meta sends no such ID. `phone` is digits only. */
export type Incoming = { messageId: string; waUserId: string; phone: string | null; at: number } & (
  | { kind: "text"; text: string }
  | { kind: "tap"; id: string }
  | { kind: "form"; token: string; days: string[] }
  | { kind: "other" }
);
/** `at` is 0 when Meta sent no usable time. */
export type TeamReply = { waUserId: string; phone?: string | null; messageId: string; at: number };

const DAY_MS = 86_400_000;
const DISCONNECTS = ["PARTNER_REMOVED", "ACCOUNT_OFFBOARDED"];

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Meta sends Unix seconds, as a string. */
const time = (v: unknown): number => (Number(v) || 0) * 1000;

/** Meta writes phone numbers with and without "+". */
function person(userId: unknown, number: unknown): { waUserId: string; phone: string | null } | null {
  const phone = str(number).replace(/\D/g, "") || null;
  const waUserId = str(userId) || phone;
  return waUserId ? { waUserId, phone } : null;
}

function formAnswer(responseJson: unknown): { token: string; days: string[] } | null {
  try {
    const { flow_token: token, days } = obj(JSON.parse(str(responseJson)));
    return typeof token === "string" && Array.isArray(days) && days.every((d) => typeof d === "string") ? { token, days } : null;
  } catch {
    return null;
  }
}

function readMessage(m: Json): Incoming | null {
  const who = person(m.from_user_id, m.from);
  const messageId = str(m.id);
  // "system" is WhatsApp's own notice (a changed number), not something the person said.
  if (!who || !messageId || m.type === "system") return null;
  const base = { messageId, ...who, at: time(m.timestamp) };
  if (m.type === "text") return { ...base, kind: "text", text: str(obj(m.text).body) };
  if (m.type === "interactive") {
    const interactive = obj(m.interactive);
    const id = str(obj(interactive.button_reply ?? interactive.list_reply).id);
    if (id) return { ...base, kind: "tap", id };
    const form = formAnswer(obj(interactive.nfm_reply).response_json);
    if (form) return { ...base, kind: "form", ...form };
  }
  return { ...base, kind: "other" };
}

export function parseWebhook(body: unknown, phoneNumberId: string): { messages: Incoming[]; teamReplies: TeamReply[]; disconnected: string | null } {
  const messages: Incoming[] = [];
  const teamReplies: TeamReply[] = [];
  let disconnected: string | null = null;
  for (const change of list(obj(body).entry).flatMap((entry) => list(entry.changes))) {
    const value = obj(change.value);
    const event = str(value.event);
    if (change.field === "account_update" && DISCONNECTS.includes(event)) {
      const reason = str(obj(value.disconnection_info).reason);
      disconnected = /^[A-Z_]+$/.test(reason) ? `${event}: ${reason}` : event;
    }
    if (!phoneNumberId || obj(value.metadata).phone_number_id !== phoneNumberId) continue;
    if (change.field === "messages") messages.push(...list(value.messages).flatMap((m) => readMessage(m) ?? []));
    if (change.field === "smb_message_echoes") {
      for (const echo of list(value.message_echoes)) {
        const who = person(echo.to_user_id, echo.to);
        const messageId = str(echo.id);
        if (who && messageId) teamReplies.push({ ...who, messageId, at: time(echo.timestamp) });
      }
    }
  }
  return { messages, teamReplies, disconnected };
}

const START_WORDS = [MANAGE_TEXT.toLowerCase(), "manage"];

/** The start words, or a tap on our own button or form less than 24 hours old. */
export function asksForMenu(m: Incoming, now: number): boolean {
  if (m.kind === "text") return START_WORDS.includes(m.text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[\s\p{P}]+$/u, ""));
  const action = m.kind === "tap" ? readActionId(m.id) : m.kind === "form" ? readActionId(m.token) : null;
  return !!action && Math.abs(now - action.at) < DAY_MS;
}
