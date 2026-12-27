import { OTP_LENGTH, zonedDateIso } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { BRAND_NAME } from "@/lib/brand";
import type { ChatPlan } from "./plan.d1";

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

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "tomorrow, Mon 28 Dec". Both dates are calendar days in the app's timezone. */
export function dayLabel(date: string, today: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return date === today ? `today, ${day}` : date === addDaysIso(today, 1) ? `tomorrow, ${day}` : day;
}

/** A name fit for a message: no WhatsApp formatting characters or line breaks, and cut to `max`. */
function clean(value: string, max: number): string {
  const text = value.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  let cut = "";
  for (const c of text) {
    if (cut.length + c.length >= max) break;
    cut += c;
  }
  return `${cut.trimEnd()}…`;
}

/** What a message needs besides the plan: the time, the app's timezone and the website. */
export type Where = { now: number; timezone: string; siteUrl: string };

const buttons = (body: string, ...list: Button[]): Reply => ({ kind: "buttons", body, buttons: list });
const button = (action: Action, label: string, now: number, orderId: string | null = null): Button => ({ id: actionId(action, orderId, now), label });
const supportButton = (now: number) => button("support", "Talk to us", now);

// Before linking, nothing may depend on whether an account exists: no name, no address, the same words and buttons.
const CODE_SENT = `we've emailed a code to that account's email. Type it here. It works for a few minutes.`;

export const connectReply = ({ now, siteUrl }: Where): Reply =>
  buttons(
    `Hi! To manage your tiffins here, connect your account.\nWe'll email a ${OTP_LENGTH}-digit code to the address on your account.\nNew to ${BRAND_NAME}? See plans: ${siteUrl}/pricing`,
    button("send_code", "Send code", now),
    supportButton(now),
  );

export const emailPrompt = ({ now, siteUrl }: Where): Reply =>
  buttons(
    `To connect your account, type the email address on your ${BRAND_NAME} account and we'll email a ${OTP_LENGTH}-digit code there.\nNew to ${BRAND_NAME}? See plans: ${siteUrl}/pricing`,
    supportButton(now),
  );

export const codeSentReply = (by: "phone" | "email", now: number): Reply =>
  buttons(`If ${by === "phone" ? "this number" : "that email"} is on a ${BRAND_NAME} account, ${CODE_SENT}`, button("other_email", "Use another email", now), supportButton(now));

export const codePrompt = (now: number): Reply =>
  buttons(`Type the ${OTP_LENGTH}-digit code from the email here.`, button("other_email", "Use another email", now), supportButton(now));

export function codeFailedReply(why: "wrong" | "expired", hasPhone: boolean, now: number): Reply {
  const what = why === "wrong" ? "That code isn't right. Type it again, or get a new code." : "That code has expired. Get a new code.";
  // The code may have been asked for either way, so each button says where the new one goes.
  return buttons(what, ...(hasPhone ? [button("send_code", "Use my number", now)] : []), button("other_email", "Use my email", now), supportButton(now));
}

export const disconnectedReply = (): Reply => ({ kind: "text", body: `WhatsApp is disconnected from your account. Send "${MANAGE_TEXT}" to connect again.` });

export const handoverReply = (): Reply => ({ kind: "text", body: `Our team will reply here. Send "manage" any time to see your tiffins again.` });

const STATUS: Record<string, string> = { payment_review: "Payment review", rejected: "Rejected" };

const planName = (p: ChatPlan) => `${clean(p.title, 60)} (${clean(p.diet, 40)})`;

/** How a plan is named. A renewal can share its size and diet with the running plan, so then the last delivery tells them apart. */
export function planLabel(p: ChatPlan, plans: ChatPlan[], today: string): string {
  const name = planName(p);
  const shared = plans.some((o) => o !== p && planName(o) === name);
  return shared && p.last ? `${name}, last delivery ${dayLabel(p.last, today)}` : name;
}

/** Why chat offers no changes to this plan, or null when it does. */
function noChanges(p: ChatPlan, siteUrl: string): string | null {
  if (p.locked) return "You can edit your plan once we confirm your payment.";
  if (p.changes === "trial") return `A trial can't be paused or moved. See it on the website: ${siteUrl}/me/deliveries`;
  if (p.changes === "website") return `Manage this plan on the website: ${siteUrl}/me/deliveries`;
  return null;
}

function cutoffLine(cutoffAt: number, { now, timezone }: Where): string {
  if (now >= cutoffAt) return "Changes for it have closed.";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(cutoffAt);
  const part = (type: string) => parts.find((x) => x.type === type)?.value ?? "";
  const time = `${part("hour")}:${part("minute")} ${part("dayPeriod").toLowerCase()}`;
  const today = zonedDateIso(now, timezone);
  const date = zonedDateIso(cutoffAt, timezone);
  const day = date === today ? "today" : date === addDaysIso(today, 1) ? "tomorrow" : `on ${dayLabel(date, today)}`;
  return `Changes close at ${time} ${day}.`;
}

export function menuReply(p: ChatPlan, o: Where & { name: string | null; label: string | null; connected?: boolean; unknown?: boolean }): Reply {
  const first = clean(o.name?.trim().split(/\s+/)[0] ?? "", 40);
  const refusal = noChanges(p, o.siteUrl);
  const next = p.next
    ? `Your next ${p.changes === "website" ? "delivery" : "tiffin"} is ${dayLabel(p.next.date, zonedDateIso(o.now, o.timezone))}.`
    : "You have no upcoming delivery.";
  const lines = [
    o.connected ? "Connected." : null,
    o.label ? `Plan: ${o.label}` : null,
    `${first ? `Hi ${first}!` : "Hi!"} ${next}`,
    refusal ?? (p.next ? cutoffLine(p.next.cutoffAt, o) : null),
    o.unknown ? `Our team is one tap away: ${refusal ? "tap Talk to us" : "tap More, then Talk to us"}.` : null,
  ];
  const id = p.orderId;
  return buttons(
    lines.filter(Boolean).join("\n"),
    ...(refusal
      ? [button("more", "More", o.now, id), supportButton(o.now)]
      : [button("pause", "Pause days", o.now, id), button("move", "Move a tiffin", o.now, id), button("more", "More", o.now, id)]),
  );
}

export function moreReply(p: ChatPlan, o: Where & { label: string | null }): Reply {
  const row = (action: Action, title: string, extra = "") => ({ id: actionId(action, p.orderId, o.now, extra), title });
  return {
    kind: "list",
    body: o.label ? `Plan: ${o.label}\nWhat would you like to do?` : "What would you like to do?",
    open: "Options",
    rows: [
      ...(noChanges(p, o.siteUrl) ? [] : [row("resume", "Resume days")]),
      row("plan", "My plan"),
      ...(o.label ? [row("plans", "Another plan")] : []),
      row("support", "Talk to us"),
      row("menu", "Open website", "web"),
    ],
  };
}

export function planReply(p: ChatPlan, o: Where): Reply {
  return buttons(
    [
      `Meal size: ${clean(p.title, 60)}`,
      `Diet: ${clean(p.diet, 40)}`,
      `Status: ${STATUS[p.status] ?? "Active"}`,
      `${p.changes === "website" ? "Remaining" : "Tiffins left"}: ${p.left}`,
      p.last ? `Last delivery: ${dayLabel(p.last, zonedDateIso(o.now, o.timezone))}` : null,
    ].filter(Boolean).join("\n"),
    button("menu", "Menu", o.now, p.orderId),
    supportButton(o.now),
  );
}

export function pickReply(plans: ChatPlan[], o: Where & { connected?: boolean; unknown?: boolean }): Reply {
  const today = zonedDateIso(o.now, o.timezone);
  const lines = [
    o.connected ? "Connected." : null,
    "You have more than one plan. Which one?",
    // A list holds 10 rows.
    plans.length > 10 ? `For the others, see the website: ${o.siteUrl}/me/deliveries` : null,
    o.unknown ? "Our team is one tap away: pick a plan, tap More, then Talk to us." : null,
  ];
  return {
    kind: "list",
    body: lines.filter(Boolean).join("\n"),
    open: "Choose plan",
    rows: plans.slice(0, 10).map((p) => {
      const shared = plans.some((x) => x !== p && planName(x) === planName(p));
      const when = shared && p.last ? `last: ${dayLabel(p.last, today)}` : p.next ? `next: ${dayLabel(p.next.date, today)}` : "no upcoming delivery";
      return { id: actionId("pick", p.orderId, o.now), title: clean(p.title, 24), note: `${clean(p.diet, 40)} · ${when}`.slice(0, 72) };
    }),
  };
}

export const noPlanReply = ({ now, siteUrl, connected }: Where & { connected?: boolean }): Reply =>
  buttons(`${connected ? "Connected.\n" : ""}You have no running or upcoming plan. See our plans: ${siteUrl}/pricing`, supportButton(now));
