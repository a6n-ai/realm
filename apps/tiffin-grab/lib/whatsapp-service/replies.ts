/** The words that open the menu: the manage link fills them in, and the webhook listens for them. */
export const MANAGE_TEXT = "Manage my tiffins";

export type Button = { id: string; label: string };
export type Reply =
  | { kind: "buttons"; body: string; buttons: Button[] }
  | { kind: "list"; body: string; open: string; rows: { id: string; title: string; note?: string }[] }
  | { kind: "days"; body: string; token: string; submit: string; days: { id: string; title: string }[] }
  | { kind: "text"; body: string };

const ACTIONS = [
  "menu", "more", "pause", "resume", "undo", "move", "plan", "plans", "pick", "support", "send_code", "other_email", "disconnect", "from", "to", "confirm",
] as const;
export type Action = (typeof ACTIONS)[number];

/** Meta's limit for a list row ID, the tightest of the places these go. */
const ID_MAX = 200;
const DAY_MS = 86_400_000;

/** Days since 1970 in three base-36 digits (enough until 2097), or null for anything that would not read back the same. */
function packDate(iso: string): string | null {
  const day = Date.parse(iso) / DAY_MS;
  if (!Number.isInteger(day) || day < 0 || day >= 36 ** 3) return null;
  return new Date(day * DAY_MS).toISOString().slice(0, 10) === iso ? `~${day.toString(36).padStart(3, "0")}` : null;
}

/** The ID of a button, list row or form: "tg:<action>:<order>:<created>:<extra>". It comes back from the client, so it never proves access. */
export function actionId(a: Action, orderId: string | null, now: number, extra = ""): string {
  const packed = extra.replace(/~|\d{4}-\d{2}-\d{2}/g, (part) => (part === "~" ? "~~" : (packDate(part) ?? part)));
  const id = `tg:${a}:${orderId ?? ""}:${now.toString(36)}:${packed}`;
  if (id.length > ID_MAX) throw new Error(`WhatsApp action ID is longer than ${ID_MAX} characters`);
  return id;
}

export function readActionId(id: string): { action: Action; orderId: string | null; at: number; extra: string } | null {
  const m = id.length <= ID_MAX ? /^tg:([a-z_]+):([\w-]*):([0-9a-z]+):((?:[^~]|~~|~[0-9a-z]{3})*)$/.exec(id) : null;
  if (!m) return null;
  const action = ACTIONS.find((a) => a === m[1]);
  const at = parseInt(m[3]!, 36);
  if (!action || !Number.isSafeInteger(at)) return null;
  const extra = m[4]!.replace(/~(~|[0-9a-z]{3})/g, (_, code: string) => (code === "~" ? "~" : new Date(parseInt(code, 36) * DAY_MS).toISOString().slice(0, 10)));
  return { action, orderId: m[2] || null, at, extra };
}

export const withMenuButton = (body: string, now: number): Reply => ({ kind: "buttons", body, buttons: [{ id: actionId("menu", null, now), label: "Menu" }] });

export const unconfirmedReply = (now: number) => withMenuButton("I couldn't confirm that change. Please check your plan before trying again.", now);

export const websitePointer = (siteUrl: string): Reply => ({ kind: "text", body: `You can manage your tiffins on our website: ${siteUrl}/me/deliveries` });
