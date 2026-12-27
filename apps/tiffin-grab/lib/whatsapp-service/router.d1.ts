// Decides the answer to one message of an open menu. An action ID comes back from the client, so it proves nothing: the person
// is whoever `m.waUserId` is linked to, and only a plan loaded for that customer is ever used.
import { eq } from "drizzle-orm";
import { OTP_LENGTH, zonedDateIso } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import type { CalendarDeps } from "@/lib/deliveries/calendar/deps";
import { asksForMenu, type Incoming } from "./incoming";
import { askedForCode, askForEmail, findLink, pendingStep, requestCode, submitCode, unlink, type Link } from "./linking.d1";
import { loadChatPlans } from "./plan.d1";
import type { Hooks } from "./process.d1";
import * as say from "./replies";

export type RouterDeps = { calendar: CalendarDeps; siteUrl: string; timezone: string; hours: string | null; now?: number };

const DAY_MS = 86_400_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = new RegExp(`^\\d(\\s*\\d){${OTP_LENGTH - 1}}$`);

type Tap = NonNullable<ReturnType<typeof say.readActionId>>;
type Turn = { db: Db; m: Incoming; where: say.Where };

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
    return say.handoverReply();
  }
  const turn: Turn = { db, m, where: { now, timezone: d.timezone, siteUrl: d.siteUrl } };
  const link = await findLink(db, m.waUserId);
  return link ? linked(turn, link, tap) : connect(turn, tap);
}

/** The linking steps of someone who is not connected yet. */
async function connect({ db, m, where }: Turn, tap: Tap | null): Promise<say.Reply> {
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
    if (link) return linked({ db, m, where }, link, null, true);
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

async function linked({ db, m, where }: Turn, link: Link, tap: Tap | null, connected = false): Promise<say.Reply> {
  const said = m.kind === "text" ? m.text.trim().toLowerCase().replace(/[\s\p{P}]+$/u, "") : "";
  if (said === "disconnect" || tap?.action === "disconnect") {
    await unlink(db, { waUserId: m.waUserId });
    return say.disconnectedReply();
  }
  const plans = await loadChatPlans(db, link.userId, where.now);
  if (plans.length === 0) return say.noPlanReply({ ...where, connected });

  const tapped = plans.find((p) => p.orderId === tap?.orderId);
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
    // Changes not made in chat yet: these lines are replaced as each one is built.
    case "pause":
    case "resume":
    case "undo":
    case "move":
    case "from":
    case "to":
    case "confirm":
      return say.websitePointer(where.siteUrl);
    default:
      return menu();
  }
}
