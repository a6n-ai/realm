// Decides the answer to one message of an open menu. An action ID comes back from the client, so it proves nothing: the person
// is whoever `m.waUserId` is linked to, and only a plan loaded for that customer is ever used.
import { eq } from "drizzle-orm";
import { NotFoundError, OTP_LENGTH, ValidationError, zonedDateIso } from "@foundry/commons";
import { isRealDate } from "@foundry/commons/util/dates";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { Calendar } from "@/lib/deliveries/calendar/calendar";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { pauseUsage } from "@/lib/deliveries/calendar/pause";
import { listPauseDays } from "@/lib/deliveries/calendar/pause-lapse";
import { moveTiffinFor, pauseDaysFor, resumeDaysFor, type Change } from "@/lib/deliveries/customer-changes.d1";
import { asksForMenu, type Incoming } from "./incoming";
import { askedForCode, askForEmail, findLink, pendingStep, requestCode, submitCode, unlink, type Link } from "./linking.d1";
import { loadChatPlans, loadMoves, MAX_CHOICES, pausableDays, pausedTrips, resumableTrips, type ChatPlan } from "./plan.d1";
import type { Hooks } from "./process.d1";
import * as say from "./replies";

export type RouterDeps = { calendar: CalendarDeps; siteUrl: string; timezone: string; hours: string | null; now?: number };

const DAY_MS = 86_400_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = new RegExp(`^\\d(\\s*\\d){${OTP_LENGTH - 1}}$`);

type Tap = NonNullable<ReturnType<typeof say.readActionId>>;
type Turn = { db: Db; m: Incoming; where: say.Where; h: Hooks; calendar: CalendarDeps };

/** The action of a tap or form, unless it is more than a day old. */
function freshTap(m: Incoming, now: number): Tap | null {
  const tap = m.kind === "tap" ? say.readActionId(m.id) : m.kind === "form" ? say.readActionId(m.token) : null;
  return tap && Math.abs(now - tap.at) < DAY_MS ? tap : null;
}

export async function route(db: Db, m: Incoming, h: Hooks, d: RouterDeps): Promise<say.Reply> {
  const now = d.now ?? Date.now();
  const tap = freshTap(m, now);
  if (tap?.action === "support") {
    h.endMenu();
    return say.handoverReply(d.hours);
  }
  const turn: Turn = { db, m, where: { now, timezone: d.timezone, siteUrl: d.siteUrl }, h, calendar: d.calendar };
  const link = await findLink(db, m.waUserId);
  return link ? linked(turn, link, tap) : connect(turn, tap);
}

/** The linking steps of someone who is not connected yet. */
async function connect(turn: Turn, tap: Tap | null): Promise<say.Reply> {
  const { db, m, where } = turn;
  const { now } = where;
  const who = { waUserId: m.waUserId, phone: m.phone };
  if (tap?.action === "send_code" && m.phone) {
    await requestCode(db, who, now);
    return say.codeSentReply("phone", now);
  }
  if (tap?.action === "send_code" || tap?.action === "other_email") {
    await askForEmail(db, m.waUserId, now);
    return say.emailPrompt(where);
  }
  const step = await pendingStep(db, m.waUserId, now);
  const text = m.kind === "text" ? m.text.trim() : "";
  if (step === "email" && EMAIL.test(text)) {
    await requestCode(db, { ...who, email: text }, now);
    return say.codeSentReply("email", now);
  }
  // With no step left, a code that was asked for is answered as expired. Digits nobody asked for are just a message.
  if (CODE.test(text) && (step === "code" || (!step && (await askedForCode(db, m.waUserId))))) {
    const result = await submitCode(db, who, text, now);
    if (result !== "linked") return say.codeFailedReply(result, !!m.phone, now);
    const link = await findLink(db, m.waUserId);
    if (link) return linked(turn, link, null, true);
  }
  if (step === "code") return say.codePrompt(now);
  if (step === "email") return say.emailPrompt(where);
  // Without a number there is nothing to match, so the email is asked for at once.
  if (!m.phone) {
    await askForEmail(db, m.waUserId, now);
    return say.emailPrompt(where);
  }
  return say.connectReply(where);
}

async function linked(turn: Turn, link: Link, tap: Tap | null, connected = false): Promise<say.Reply> {
  const { db, m, where } = turn;
  const said = m.kind === "text" ? m.text.trim().toLowerCase().replace(/[\s\p{P}]+$/u, "") : "";
  if (said === "disconnect" || tap?.action === "disconnect") {
    await unlink(db, { waUserId: m.waUserId });
    return say.disconnectedReply();
  }
  const plans = await loadChatPlans(db, link.userId, where.now);
  if (plans.length === 0) return say.noPlanReply({ ...where, connected });

  const tapped = plans.find((p) => p.orderId === tap?.orderId);
  if (m.kind === "form" && !(tapped && (tap?.action === "pause" || tap?.action === "resume"))) return say.oldFormReply(where.now);
  // A tap naming a plan that is not this customer's counts for nothing.
  const action = tap?.orderId && !tapped ? undefined : tap?.action;
  const unknown = !connected && !action && !asksForMenu(m, where.now);
  const plan = tapped ?? plans.find((p) => p.orderId === link.orderId) ?? (plans.length === 1 ? plans[0] : undefined);
  if (!plan || (action === "plans" && plans.length > 1)) return say.pickReply(plans, { ...where, connected, unknown });

  const label = plans.length > 1 ? say.planLabel(plan, plans, zonedDateIso(where.now, where.timezone)) : null;
  const menu = () => say.menuReply(plan, { ...where, name: link.name, label, connected, unknown });
  switch (action) {
    case "pick":
      await db.update(s.whatsappLinks).set({ orderId: plan.orderId }).where(eq(s.whatsappLinks.waUserId, m.waUserId));
      return menu();
    case "more":
      return say.moreReply(plan, { ...where, label });
    case "plan":
      return say.planReply(plan, where);
    case "menu":
      return tap?.extra === "web" ? say.websitePointer(where.siteUrl) : menu();
    case "pause":
    case "resume":
    case "undo":
    case "move":
    case "from":
    case "to":
    case "confirm": {
      if (!tapped) return menu();
      const refusal = say.noChangesReply(plan, { ...where, label });
      if (refusal) return refusal;
      const about: About = { plan, label, userId: link.userId };
      if (action === "move" || action === "from" || action === "to" || action === "confirm") return move(turn, about, action, tap!.extra);
      if (action !== "undo" && m.kind !== "form") return dayForm(turn, about, action);
      const days = pickedDates(m.kind === "form" ? m.days : [tap!.extra]);
      if (!days) return say.unreadableDaysReply(where.now);
      return action === "pause" ? pause(turn, about, days) : resume(turn, about, days);
    }
    default:
      return menu();
  }
}

type About = { plan: ChatPlan; label: string | null; userId: string };

/** The dates of the ticked choices, or null unless every one is a real date. They come from the client: whether they are on the plan is checked next. */
function pickedDates(choices: string[]): string[] | null {
  if (choices.length < 1 || choices.length > MAX_CHOICES) return null;
  const dates = choices.flatMap((c) => c.split("+"));
  return dates.every(isRealDate) ? [...new Set(dates)].sort() : null;
}

async function dayForm(turn: Turn, { plan, label }: About, kind: "pause" | "resume"): Promise<say.Reply> {
  const { db, where } = turn;
  const o = { ...where, orderId: plan.orderId, label };
  if (kind === "pause") {
    const { limits, used } = await pauseRules(turn, plan.orderId);
    const why = say.limitReached(limits, used);
    if (why) return say.limitReply(why, { planName: label, now: where.now });
    return say.daysReply(kind, await pausableDays(db, plan.orderId, where.now), o);
  }
  const [choices, days] = await Promise.all([resumableTrips(db, plan.orderId, where.now), listPauseDays(db, plan.orderId, where.now)]);
  return say.daysReply(kind, choices, { ...o, past: days.some((d) => d.lapsed) });
}

/**
 * Makes the change. The shared code refuses with these two errors only before its first write, and with internal wording, so they are
 * answered in ours. Anything else leaves the outcome unknown and must surface.
 */
async function apply<T>({ h }: Turn, refused: (message: string) => say.Reply, change: () => Promise<T>, done: (result: T) => say.Reply): Promise<say.Reply> {
  await h.applying();
  let result: T;
  try {
    result = await change();
  } catch (e) {
    if (e instanceof ValidationError || e instanceof NotFoundError) return refused(e.message);
    throw e;
  }
  return done(result);
}

const changeBy = ({ calendar, where }: Turn, userId: string): Change => ({ caller: { userId, staff: null }, deps: calendar, now: where.now });

/** What the replies need to know about the plan. Read before the change, so nothing can fail after it. */
async function pauseRules({ db, calendar, where }: Turn, orderId: string) {
  const cal = await Calendar.load(db, orderId, where.now);
  if (!cal) throw new Error("The plan is gone");
  return { limits: await calendar.pauseLimits(cal.order), used: pauseUsage(cal), autoMove: cal.order.autoMovePaused };
}

async function pause(turn: Turn, { plan, label, userId }: About, days: string[]): Promise<say.Reply> {
  const { db, where } = turn;
  const { orderId } = plan;
  const open = new Set((await listPauseDays(db, orderId, where.now)).filter((d) => !d.paused).map((d) => d.date));
  const wanted = days.filter((d) => open.has(d));
  if (wanted.length === 0) return say.tooLateReply({ planName: label, now: where.now });
  // One date the plan no longer has would refuse the rest, so these are only reported.
  const closed = days.filter((d) => !open.has(d));
  const { limits, autoMove } = await pauseRules(turn, orderId);
  const refused = (message: string) => say.refusedReply(message, limits, { planName: label, now: where.now });
  return apply(turn, refused, () => pauseDaysFor(db, changeBy(turn, userId), orderId, wanted), (o) =>
    say.pauseReply(
      { ...o, tooLate: [...o.tooLate, ...closed].sort(), skipped: [...o.skipped, ...closed].sort() },
      { orderId, planName: label, autoMove, capped: limits.maxPauses != null, now: where.now, today: zonedDateIso(where.now, where.timezone), siteUrl: where.siteUrl },
    ));
}

/** Resumes whole deliveries only: leaving a day of one paused would move it to the end of the plan. */
async function resume(turn: Turn, { plan, label, userId }: About, days: string[]): Promise<say.Reply> {
  const { db, where } = turn;
  const { orderId } = plan;
  const trips = (await pausedTrips(db, orderId, where.now)).trips.filter((t) => t.days.some((d) => days.includes(d)));
  if (trips.length === 0) return say.tooLateReply({ planName: label, now: where.now });
  const { limits } = await pauseRules(turn, orderId);
  const wanted = trips.flatMap((t) => t.days);
  const refused = (message: string) => say.refusedReply(message, limits, { planName: label, now: where.now });
  return apply(turn, refused, () => resumeDaysFor(db, changeBy(turn, userId), orderId, wanted), ({ resumed, reclosed }) => {
    // The result names a closed delivery by its own date: say every eating day on it.
    const closed = reclosed.map((r) => ({ ...r, dates: trips.find((t) => t.date === r.date)?.days ?? [r.date] }));
    const settled = new Set([...resumed, ...closed.flatMap((r) => r.dates)]);
    const unchanged = [...new Set([...days, ...wanted])].filter((d) => !settled.has(d)).sort();
    return say.resumeReply({ resumed, reclosed: closed, unchanged }, { planName: label, now: where.now, today: zonedDateIso(where.now, where.timezone) });
  });
}

/**
 * Which tiffin, to which day, the question, the change: each tap carries what was chosen so far, and counts only while it is still offered.
 * `version` stops an old Move button: on a day with two tiffins, the same choice is offered again after the first one moved.
 * The question is asked again when the tiffin would now arrive differently than it said.
 */
async function move(turn: Turn, { plan, label, userId }: About, step: "move" | "from" | "to" | "confirm", extra: string): Promise<say.Reply> {
  const { db, where } = turn;
  const c = { orderId: plan.orderId, planName: label, now: where.now };
  const moves = await loadMoves(db, userId, plan.orderId, where.now);
  if (step === "move") return say.sourcesReply(moves.sources, extra, c);
  const { deliveryId, from, rest } = say.readMoveChoice(extra);
  const source = moves.sources.find((x) => x.deliveryId === deliveryId && x.date === from);
  if (!source) return step === "confirm" ? say.planChangedReply(c) : say.goneReply(null, c);
  const targets = moves.targets(source);
  if (step === "from") return say.targetsReply(source, targets, rest[0], c);
  const [to, version, ...arrival] = rest;
  const target = targets.find((x) => x.date === to);
  if (!target) return say.goneReply(source, c);
  if (step === "to") return say.moveQuestion(source, target, c);
  if (version !== source.version) return say.planChangedReply(c);
  if (arrival.join() !== say.arrivalFacts(target).join()) return say.moveQuestion(source, target, c);
  return apply(
    turn,
    (message) => say.moveRefusedReply(message, c),
    () => moveTiffinFor(db, changeBy(turn, userId), source.deliveryId, target.date, { from: source.date, count: 1 }),
    // `merged` is also true on its own delivery and on a day whose own tiffin had left.
    ({ carriedOn, merged }) => say.movedReply(source, { date: target.date, carriedOn, joins: merged && target.joins }, c),
  );
}
