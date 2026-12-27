// The only outgoing calls to Meta. Errors carry status and code, never Meta's message, the token or the recipient.
import type { Reply } from "./replies";

const GRAPH = "https://graph.facebook.com/v27.0";
const TIMEOUT_MS = 10_000;
/** On the button that opens the form. The form's own button says `submit`. */
const OPEN_FORM = "Choose days";
/** The first screen of the day-picking form: the form's JSON must use this screen ID. */
export const DAY_SCREEN = "DAYS";

/** Safe to log: it holds the HTTP status (or why there was none) and Meta's error code, nothing else. */
export class WhatsAppSendError extends Error {
  constructor(
    readonly status: number | "timeout" | "unreachable",
    readonly code: number | null = null,
  ) {
    const why = status === "timeout" ? "timed out" : status === "unreachable" ? "could not reach Meta" : `HTTP ${status}, error ${code ?? "unknown"}`;
    super(`WhatsApp send failed: ${why}`);
    this.name = "WhatsAppSendError";
  }
}

/** Meta rejects anything past its limits, so fail here rather than cut a label. */
function within(value: string, max: number, what: string): string {
  if (value.length > max) throw new Error(`WhatsApp ${what} is longer than ${max} characters`);
  return value;
}

function atMost<T>(items: T[], max: number, what: string): T[] {
  if (items.length < 1 || items.length > max) throw new Error(`WhatsApp takes 1 to ${max} ${what}, got ${items.length}`);
  return items;
}

function content(reply: Reply, formId: string): Record<string, unknown> {
  if (reply.kind === "text") return { type: "text", text: { body: within(reply.body, 4096, "text") } };
  const interactive = (type: string, bodyMax: number, action: Record<string, unknown>) => ({
    type: "interactive",
    interactive: { type, body: { text: within(reply.body, bodyMax, "body") }, action },
  });
  switch (reply.kind) {
    case "buttons":
      return interactive("button", 1024, {
        buttons: atMost(reply.buttons, 3, "buttons").map((b) => ({
          type: "reply",
          reply: { id: within(b.id, 256, "button ID"), title: within(b.label, 20, "button label") },
        })),
      });
    case "list": {
      const open = within(reply.open, 20, "list button");
      const rows = atMost(reply.rows, 10, "rows").map((r) => ({
        id: within(r.id, 200, "row ID"),
        title: within(r.title, 24, "row title"),
        ...(r.note ? { description: within(r.note, 72, "row note") } : {}),
      }));
      return interactive("list", 4096, { button: open, sections: [{ title: open, rows }] });
    }
    case "days": {
      const submit = within(reply.submit, 20, "button label");
      const days = atMost(reply.days, 20, "days").map((d) => ({ id: d.id, title: within(d.title, 30, "day title") }));
      return interactive("flow", 1024, {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_id: formId,
          flow_token: reply.token,
          flow_cta: OPEN_FORM,
          flow_action: "navigate",
          flow_action_payload: { screen: DAY_SCREEN, data: JSON.stringify({ days, submit }) },
        },
      });
    }
  }
}

export function toMetaMessage(to: string, reply: Reply, formId: string): Record<string, unknown> {
  // A sender without a phone number is known by a business-scoped user ID ("US.123…"), which Meta takes as `recipient`.
  const address = /^[A-Z]{2}\./.test(to) ? { recipient: to } : { to };
  return { messaging_product: "whatsapp", recipient_type: "individual", ...address, ...content(reply, formId) };
}

export async function sendReply(
  s: { phoneNumberId: string; accessToken: string; formId: string },
  to: string,
  reply: Reply,
  f: typeof fetch = fetch,
): Promise<{ sentId: string }> {
  const message = JSON.stringify(toMetaMessage(to, reply, s.formId));
  let res: Response;
  try {
    res = await f(`${GRAPH}/${encodeURIComponent(s.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${s.accessToken}`, "Content-Type": "application/json" },
      body: message,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    // No `cause`: a header error quotes the token.
    throw new WhatsAppSendError((e as Error | null)?.name === "TimeoutError" ? "timeout" : "unreachable");
  }
  const body = (await res.json().catch(() => null)) as { messages?: { id?: string }[]; error?: { code?: unknown } } | null;
  const code = body?.error?.code;
  if (!res.ok) throw new WhatsAppSendError(res.status, typeof code === "number" ? code : null);
  const sentId = body?.messages?.[0]?.id;
  if (!sentId) throw new WhatsAppSendError(res.status);
  return { sentId };
}

export async function checkConnection(
  s: { phoneNumberId: string; accessToken: string; formId: string; e164: string },
  f: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const read = async (id: string, field: string, what: string) => {
    const res = await f(`${GRAPH}/${encodeURIComponent(id)}?fields=${field}`, {
      headers: { Authorization: `Bearer ${s.accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as { status?: string; display_phone_number?: string; error?: { code?: number } } | null;
    return res.ok ? { body } : { reason: `Meta rejected the ${what} or the access token (error ${body?.error?.code ?? res.status})` };
  };
  try {
    const phone = await read(s.phoneNumberId, "display_phone_number", "phone number ID");
    if (phone.reason) return { ok: false, reason: phone.reason };
    const digits = (n: string | undefined) => (n ?? "").replace(/\D/g, "");
    if (digits(phone.body?.display_phone_number) !== digits(s.e164)) return { ok: false, reason: "This phone number ID belongs to a different number." };
    const form = await read(s.formId, "status", "form ID");
    if (form.reason) return { ok: false, reason: form.reason };
    if (form.body?.status !== "PUBLISHED") return { ok: false, reason: "The form is not published. Publish it in WhatsApp Manager." };
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not reach Meta. Try again." };
  }
}
