import { OTP_LENGTH, zonedDateIso } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { BRAND_NAME } from "@/lib/brand";
import type { PauseOutcome } from "@/lib/deliveries/customer-changes.d1";
import { fullDayName } from "@/lib/deliveries/schedule/coverage";
import type { ChatPlan, DayChoice, MoveSource, MoveTarget } from "./plan.d1";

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

/** "Mon 28", and "Mon 28 Dec". */
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
const shortDay = (date: string) => `${weekday(date)} ${Number(date.slice(8))}`;
const plainDay = (date: string) => `${shortDay(date)} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

/** "tomorrow, Mon 28 Dec". Both dates are calendar days in the app's timezone. */
export function dayLabel(date: string, today: string): string {
  const day = plainDay(date);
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

/** `hours` is `publicHoursText`, or null while staff have set none. */
export const handoverReply = (hours: string | null): Reply => ({
  kind: "text",
  body: `Our team will reply here. Send "manage" any time to see your tiffins again.${hours ? `\nSupport hours: ${hours}.` : ""}`,
});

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

/** Meta's limit for the title of a form option. */
const TITLE_MAX = 30;

/** One tick box: "Fri 11 Jan (with Sat 12)", shortened when a delivery carries many days. */
export function choiceTitle(dates: string[]): string {
  const [first, ...rest] = dates;
  const day = plainDay(first!);
  if (rest.length === 0) return day;
  const titles = [rest.map(shortDay).join(", "), rest.map(weekday).join(", "), `${rest.length} more days`].map((others) => `${day} (with ${others})`);
  return titles.find((t) => t.length <= TITLE_MAX) ?? day;
}

/** "Wed 30, Thu 31 Dec and Fri 1 Jan", naming at most `cap` days. One day alone can read "tomorrow, Mon 28 Dec". */
function dayList(dates: string[], today: string, cap: number): string {
  if (dates.length === 1) return dayLabel(dates[0]!, today);
  const shown = dates.slice(0, cap);
  const names = shown.map((d, i) => (shown[i + 1]?.slice(0, 7) === d.slice(0, 7) ? shortDay(d) : plainDay(d)));
  const last = dates.length > cap ? `${dates.length - cap} more` : names.pop();
  return `${names.join(", ")} and ${last}`;
}

/** Meta's limit for the body of a message with buttons. */
const BODY_MAX = 1024;

/** The change is already made when these are written, so a long list is shortened rather than failing the send. */
function fitted(lines: (cap: number) => (string | null | false)[]): string {
  for (let cap = 160; ; cap = Math.floor(cap / 2)) {
    const body = lines(cap).filter(Boolean).join("\n");
    if (body.length <= BODY_MAX || cap <= 2) return body;
  }
}

const planLine = (name: string | null) => (name ? `Plan: ${name}` : null);
const unchangedLine = (dates: string[], today: string, cap: number, done: string) =>
  dates.length > 0 && `Not changed: ${dayList(dates, today, cap)} (too late, or already ${done} or moved).`;

/** The form for `kind`, or why there is nothing to choose. `past`: some paused days are past their cutoff. */
export function daysReply(
  kind: "pause" | "resume",
  choices: { days: DayChoice[]; more: boolean },
  o: Where & { orderId: string; label: string | null; past?: boolean },
): Reply {
  const site = `${o.siteUrl}/me/deliveries`;
  const past = o.past ? "Paused days past their cutoff can only be moved: tap Menu, then Move a tiffin." : null;
  const body = (...lines: (string | null)[]) => [planLine(o.label), ...lines].filter(Boolean).join("\n");
  if (choices.days.length === 0) {
    const none = kind === "pause" ? "There are no upcoming days you can pause." : "There are no paused days you can resume.";
    return buttons(
      body(none, past, `See your deliveries on the website: ${site}`),
      ...(past ? [button("move", "Move a tiffin", o.now, o.orderId)] : []),
      button("menu", "Menu", o.now, o.orderId),
    );
  }
  return {
    kind: "days",
    body: body(
      kind === "pause" ? "Which days would you like to pause?" : "Which deliveries would you like to bring back?",
      choices.more ? `The form shows the next ${choices.days.length}. For the others, or on WhatsApp Web, use the website: ${site}` : `On WhatsApp Web, use the website: ${site}`,
      past,
    ),
    token: actionId(kind, o.orderId, o.now),
    submit: kind === "pause" ? "Pause" : "Resume",
    days: choices.days,
  };
}

/** Why chat cannot change this plan, or null when it can. */
export function noChangesReply(p: ChatPlan, o: Where & { label: string | null }): Reply | null {
  const why = noChanges(p, o.siteUrl);
  if (!why) return null;
  const link = `${o.siteUrl}/me/deliveries`;
  const lines = [planLine(o.label), why, why.includes(link) ? null : `See it on the website: ${link}`];
  return buttons(lines.filter(Boolean).join("\n"), button("menu", "Menu", o.now, p.orderId), supportButton(o.now));
}

function undoButton(orderId: string, dates: string[], now: number): Button | null {
  try {
    return { id: actionId("undo", orderId, now, dates.join("+")), label: "Undo" };
  } catch {
    return null; // Too many dates for one button.
  }
}

export function pauseReply(
  o: PauseOutcome,
  c: { orderId: string; planName: string | null; autoMove: boolean; capped: boolean; now: number; today: string; siteUrl: string },
): Reply {
  const whole = o.whole.length > 0;
  const undo = whole ? undoButton(c.orderId, o.whole, c.now) : null;
  const body = fitted((cap) => {
    const days = (dates: string[]) => dayList(dates, c.today, cap);
    return [
      planLine(c.planName),
      whole && `Paused: ${days(o.whole)}.`,
      o.movedToEnd.length > 0 && `Paused and moved to the end of your plan: ${days(o.movedToEnd)}.`,
      // Only the day is known: with two tiffins on it, one may have moved or none.
      o.stuck.length > 0 && `We couldn't move every tiffin for ${days(o.stuck)}, so at least one still comes${o.stuck.length > 1 ? " on each day. Check them" : ". Check it"} on the website: ${c.siteUrl}/me/deliveries`,
      unchangedLine(o.tooLate, c.today, cap, "paused"),
      whole && c.autoMove && "Tiffins that stay paused are added to the end of your plan.",
      whole && c.capped && "If you resume, this pause still counts towards the number of pauses your plan allows.",
      whole && !undo && "To bring them back, tap Menu, More, then Resume days.",
    ];
  });
  return buttons(body, ...(undo ? [undo] : []), button("menu", "Menu", c.now, c.orderId));
}

export type ResumeOutcome = {
  resumed: string[];
  /** Deliveries a holiday closed again, with every eating day on them. `placed`: an extra day was added for them. */
  reclosed: { dates: string[]; holidayName: string; placed: boolean }[];
  unchanged: string[];
};

export function resumeReply(o: ResumeOutcome, c: { planName: string | null; now: number; today: string }): Reply {
  const closed = (placed: boolean, cap: number) => {
    const hit = o.reclosed.filter((r) => r.placed === placed);
    if (hit.length === 0) return null;
    const names = new Set(hit.map((r) => r.holidayName));
    const why = names.size === 1 ? clean(hit[0]!.holidayName, 40) : "holidays";
    const next = placed ? "We added this to the end of your plan instead." : "Our team will find another day for this.";
    return `Closed for ${why}: ${dayList(hit.flatMap((r) => r.dates).sort(), c.today, cap)}. ${next}`;
  };
  const body = fitted((cap) => [
    planLine(c.planName),
    o.resumed.length > 0 && `Back on: ${dayList(o.resumed, c.today, cap)}.`,
    closed(true, cap),
    closed(false, cap),
    unchangedLine(o.unchanged, c.today, cap, "resumed"),
  ]);
  return withMenuButton(body, c.now);
}

export type PauseLimits = { maxPauses: number | null; maxPauseDaysTotal: number | null; maxPauseStretchDays: number | null };

const TOO_LATE = "It's too late to change those days, or they were already changed.";
const count = (n: number | null, one: string) => `${n ?? 0} ${one}${n === 1 ? "" : "s"}`;

const NO_PAUSES = "Your plan doesn't allow pauses.";
const allowance = (l: PauseLimits, kind: "pauses" | "days") =>
  `Your plan allows ${kind === "pauses" ? count(l.maxPauses, "pause") : `${count(l.maxPauseDaysTotal, "paused day")} in total`}`;

/** Why nothing more can be paused, by the website's rule (pause-sheet.tsx), or null while something can. */
export function limitReached(l: PauseLimits, used: { count: number; daysUsed: number }): string | null {
  if (Object.values(l).includes(0)) return NO_PAUSES;
  if (l.maxPauses != null && used.count >= l.maxPauses) return `${allowance(l, "pauses")}, and none are left.`;
  if (l.maxPauseDaysTotal != null && used.daysUsed >= l.maxPauseDaysTotal) return `${allowance(l, "days")}, and none are left.`;
  return null;
}

export const limitReply = (why: string, c: { planName: string | null; now: number }): Reply => withMenuButton([planLine(c.planName), why].filter(Boolean).join("\n"), c.now);

const PAYMENT_LOCKED = "You can edit your plan once we confirm your payment.";

/** Our own words for each refusal of the shared pause and resume code. Its messages are internal: one not listed here is never shown. */
const REFUSALS: Record<string, (l: PauseLimits) => string> = {
  "pause limit reached": (l) => (l.maxPauses === 0 ? NO_PAUSES : `${allowance(l, "pauses")}, and none are left.`),
  "pause range too long": (l) => (l.maxPauseStretchDays === 0 ? NO_PAUSES : `Your plan allows at most ${count(l.maxPauseStretchDays, "day")} in one pause. Choose fewer days.`),
  "pause days limit exceeded": (l) => (l.maxPauseDaysTotal === 0 ? NO_PAUSES : `${allowance(l, "days")}, and this would go over it.`),
  "Cutoff has passed for those days": () => TOO_LATE,
  "There are no paused days to resume for those dates": () => TOO_LATE,
  [PAYMENT_LOCKED]: () => PAYMENT_LOCKED,
};

/** `message`: what the shared code threw before writing anything. */
export function refusedReply(message: string, limits: PauseLimits, c: { planName: string | null; now: number }): Reply {
  const why = Object.hasOwn(REFUSALS, message) ? REFUSALS[message]!(limits) : "Please check your plan and try again.";
  return withMenuButton([planLine(c.planName), `Nothing was changed. ${why}`].filter(Boolean).join("\n"), c.now);
}

export const tooLateReply = (c: { planName: string | null; now: number }): Reply =>
  withMenuButton([planLine(c.planName), `Nothing was changed. ${TOO_LATE}`].filter(Boolean).join("\n"), c.now);

export const unreadableDaysReply = (now: number): Reply => withMenuButton("Nothing was changed. I couldn't read the days you chose. Please choose them again.", now);

export const oldFormReply = (now: number): Reply => withMenuButton("That form can't be used any more, so nothing was changed. Tap Menu to start again.", now);

/** The same for a move, by how the message starts: the rest of it holds dates and names. */
const MOVE_REFUSALS: [starts: string, said: string][] = [
  [PAYMENT_LOCKED, PAYMENT_LOCKED],
  ["This delivery is locked", "It's too late to move that tiffin."],
  ["This tiffin is on hold", "That tiffin can be moved once its delivery day is over."],
  ["This delivery has already been rescheduled", "That tiffin was already moved."],
  ["That day isn't part of this trip anymore", "That tiffin was already moved."],
  ["This tiffin is already back in the plan's pool", "That tiffin was already moved."],
  ["The kitchen is closed that day", "Our kitchen is closed that day. Please check your plan."],
  ["That day's cutoff has already passed", "It's too late to choose that day. Choose another day."],
  ["Reschedule date cannot be in the past", "It's too late to choose that day. Choose another day."],
  ["Kitchen is closed on", "Our kitchen is closed on that day. Choose another day."],
  ["Your renewal already delivers", "Another plan of yours already delivers on that day. Choose another day."],
  ["Your earlier plan already delivers", "Another plan of yours already delivers on that day. Choose another day."],
  ["A delivery can carry at most", "The delivery on that day is full. Choose another day."],
  ["A tiffin can be moved up to", "That day is too far ahead. Choose an earlier day."],
  ["You already have a delivery on that day", "That day can't take another tiffin. Choose another day."],
  ["This delivery isn't going out", "That day can't take another tiffin. Choose another day."],
];

type MoveContext = { orderId: string; planName: string | null; now: number };
const moveButtons = ({ orderId, now }: MoveContext) => [button("move", "Move a tiffin", now, orderId), button("menu", "Menu", now, orderId)];
const moveBody = (c: MoveContext, ...lines: (string | null)[]) => [planLine(c.planName), ...lines].filter(Boolean).join("\n");

export function moveRefusedReply(message: string, c: MoveContext): Reply {
  const why = MOVE_REFUSALS.find(([starts]) => message.startsWith(starts))?.[1] ?? "Please check your plan and try again.";
  return buttons(moveBody(c, `Nothing was changed. ${why}`), ...moveButtons(c));
}

/** What the taps of a move carry: "<delivery>+<its day>", then a page (from), the new day (to), or the new day and what the question was based on (confirm). */
const moveChoice = (s: MoveSource, ...rest: (string | number)[]) => [s.deliveryId, s.date, ...rest].join("+");
export function readMoveChoice(extra: string) {
  const [deliveryId, from, ...rest] = extra.split("+");
  return { deliveryId, from, rest };
}
/** What the question says about the arrival, as its Move button carries it. */
export const arrivalFacts = (t: MoveTarget) => [t.carriedOn, t.joins ? "1" : "0"];

/** A list holds 10 rows. */
const LIST_MAX = 10;

/** One page of a long list. The last page has no "More days", so it can hold one more. */
function listPage<T>(items: T[], asked: string | undefined, row: (item: T) => { id: string; title: string; note?: string }, moreId: (page: number) => string) {
  const step = LIST_MAX - 1;
  const last = Math.max(0, Math.ceil((items.length - LIST_MAX) / step));
  const wanted = /^\d{1,3}$/.test(asked ?? "") ? Number(asked) : 0;
  const page = wanted > last ? 0 : wanted;
  const start = page * step;
  const rows = items.slice(start, page === last ? undefined : start + step).map(row);
  return page === last ? rows : [...rows, { id: moreId(page + 1), title: "More days" }];
}

export function sourcesReply(sources: MoveSource[], page: string, c: MoveContext): Reply {
  if (sources.length === 0) return withMenuButton(moveBody(c, "There are no tiffins you can move right now."), c.now);
  const row = (s: MoveSource) => {
    const notes = [
      s.state === "paused" ? "Paused" : s.state === "missed" ? "Not delivered" : null,
      s.tiffins > 1 ? `${s.tiffins} tiffins` : null,
      s.arrives !== s.date && s.state === "upcoming" ? `Arrives ${plainDay(s.arrives)}` : null,
    ].filter(Boolean);
    return { id: actionId("from", c.orderId, c.now, moveChoice(s)), title: s.title, ...(notes.length ? { note: notes.join(", ") } : {}) };
  };
  return { kind: "list", body: moveBody(c, "Which tiffin?"), open: "Choose tiffin", rows: listPage(sources, page, row, (p) => actionId("move", c.orderId, c.now, String(p))) };
}

export function targetsReply(source: MoveSource, targets: MoveTarget[], page: string | undefined, c: MoveContext): Reply {
  if (targets.length === 0) return buttons(moveBody(c, `There is no free day to move ${plainDay(source.date)} to right now.`), ...moveButtons(c));
  const row = (t: MoveTarget) => {
    const day = t.carriedOn !== t.date ? `Arrives ${plainDay(t.carriedOn)}` : null;
    const note = t.joins ? (day ? `${day}, with another delivery` : "With another delivery") : day;
    return { id: actionId("to", c.orderId, c.now, moveChoice(source, t.date)), title: plainDay(t.date), ...(note ? { note } : {}) };
  };
  return { kind: "list", body: moveBody(c, "To which day?"), open: "Choose day", rows: listPage(targets, page, row, (p) => actionId("from", c.orderId, c.now, moveChoice(source, p))) };
}

/** How the moved tiffin arrives, or null when it simply comes on its new day. */
function arrival(s: MoveSource, t: MoveTarget): string | null {
  if (t.carriedOn === s.arrives) return `It still arrives ${plainDay(t.carriedOn)}`;
  const day = t.carriedOn === t.date ? "" : ` ${plainDay(t.carriedOn)}`;
  if (t.joins) return `It arrives${day} together with another delivery`;
  return day ? `It arrives${day}` : null;
}

export function moveQuestion(s: MoveSource, t: MoveTarget, c: MoveContext): Reply {
  const day = plainDay(s.date);
  const some = s.tiffins > s.each ? `This moves ${s.each} of the ${s.tiffins} tiffins for ${day}.` : s.each > 1 ? `This moves all ${s.each} tiffins for ${day}.` : null;
  return buttons(
    moveBody(c, `Move ${day} to ${plainDay(t.date)}?`, some, `${arrival(s, t) ?? "It arrives that day"}, with ${fullDayName(t.date)}'s menu.`),
    { id: actionId("confirm", c.orderId, c.now, moveChoice(s, t.date, s.version, ...arrivalFacts(t))), label: "Move" },
    button("menu", "Cancel", c.now, c.orderId),
  );
}

export function movedReply(s: MoveSource, t: MoveTarget, c: MoveContext): Reply {
  const how = arrival(s, t);
  return buttons(
    moveBody(c, `Moved ${plainDay(s.date)} to ${plainDay(t.date)}.`, how && `${how}.`),
    button("move", "Move another", c.now, c.orderId),
    button("menu", "Menu", c.now, c.orderId),
  );
}

/** A tap on a choice that is not offered any more. `source`: its tiffin still is, so only the day has to be chosen again. */
export function goneReply(source: MoveSource | null, c: MoveContext): Reply {
  const again = source ? { id: actionId("from", c.orderId, c.now, moveChoice(source)), label: "Another day" } : button("move", "Move a tiffin", c.now, c.orderId);
  return buttons(moveBody(c, "Nothing was changed. That choice is no longer available."), again, button("menu", "Menu", c.now, c.orderId));
}

/** A tap on Move after its delivery changed or its tiffin left. It may have been an earlier tap that changed it, so this speaks only for this one. */
export const planChangedReply = (c: MoveContext): Reply => buttons(moveBody(c, "Your plan has changed since I asked, so this tap changed nothing. Please choose again."), ...moveButtons(c));
