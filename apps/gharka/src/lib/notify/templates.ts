import type { Details } from "../organization/schemas";
import type { NotifyEvent, NotifyVars } from "./outbox";
import { code, cta, details, eyebrow, layout, p, title } from "../mail/layout";
const aed = (fils: unknown) => `AED ${(Number(fils) / 100).toFixed(2)}`;
const day = (iso: unknown) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${String(iso)}T00:00:00Z`));
const dayList = (v: unknown) => (Array.isArray(v) ? v.map(day).join(", ") : day(v));

/** `details` is the summary card: one "Label: {{variable}}" row per line. Missing means the built-in card; empty means none. */
export type Template = { subject: string; body: string; details?: string };
type Ctx = { name: string; kitchen: string; phone: string };
type Var = { key: string; label: string; sample: string; value: (v: NotifyVars, c: Ctx) => string };

export type EventCategory = "Orders" | "Payments" | "Wallet" | "Schedule" | "Support" | "Reminders" | "Account";
export const EVENT_INFO: Record<NotifyEvent, { label: string; category: EventCategory }> = {
  order_created: { label: "Order booked", category: "Orders" },
  order_cancelled: { label: "Order cancelled", category: "Orders" },
  payment_received: { label: "Payment received", category: "Payments" },
  refund_issued: { label: "Refund", category: "Payments" },
  wallet_credited: { label: "Wallet credit", category: "Wallet" },
  holiday_declared: { label: "Kitchen closed", category: "Schedule" },
  holiday_removed: { label: "Kitchen open again", category: "Schedule" },
  ticket_created: { label: "Support request", category: "Support" },
  ticket_reply: { label: "Support reply", category: "Support" },
  ticket_resolved: { label: "Request resolved", category: "Support" },
  payment_reminder: { label: "Payment reminder", category: "Reminders" },
  renewal_reminder: { label: "Renewal reminder", category: "Reminders" },
  order_completed: { label: "Plan finished", category: "Orders" },
  sign_in_code: { label: "Sign-in code", category: "Account" },
  email_verification_code: { label: "Email verification code", category: "Account" },
  password_reset_code: { label: "Password reset code", category: "Account" },
  staff_invite: { label: "Team invite", category: "Account" },
  welcome: { label: "Welcome", category: "Account" },
  announcement: { label: "Announcement", category: "Schedule" },
  password_changed: { label: "Password changed", category: "Account" },
};

const NAME: Var = { key: "name", label: "Customer name", sample: "Asha", value: (_v, c) => c.name };
const KITCHEN: Var = { key: "kitchen", label: "Kitchen name", sample: "Ghar Ka", value: (_v, c) => c.kitchen };
const PHONE: Var = { key: "phone", label: "Kitchen phone", sample: "+971 4 000 0000", value: (_v, c) => c.phone };
const fromPayload = (key: string, label: string, sample: string, format: (x: unknown) => string = String): Var => ({
  key,
  label,
  sample,
  value: (v) => format(v[key]),
});
// Gharka's address only sends, so a ticket mail says how to answer.
const HOW_TO_REPLY: Var = {
  key: "howToReply",
  label: "How to answer us",
  sample: "To answer, call or message us on +971 4 000 0000. Replies to this email are not read.",
  value: (_v, c) => `To answer, call or message us${c.phone ? ` on ${c.phone}` : ""}. Replies to this email are not read.`,
};
const PLAN = fromPayload("planName", "Plan name", "Full Meal");
const AMOUNT = fromPayload("amount", "Amount", "AED 100.00", aed);
const SUBJECT = fromPayload("subject", "Request subject", "Late meal");

const COMMON = [NAME, KITCHEN, PHONE];
const CODE = fromPayload("code", "Code", "482910");
const CANCEL_NOTE: Var = {
  key: "cancelNote",
  label: "What happens to deliveries",
  sample: "Meals that were already past their cutoff are still delivered.",
  value: (v) => (v.waiting ? "No deliveries were booked." : "Meals that were already past their cutoff are still delivered."),
};
const REFUND_NOTE: Var = {
  key: "refundNote",
  label: "Where the refund went",
  sample: "We put AED 100.00 back into your wallet.",
  value: (v) => (v.toWallet ? `We put ${aed(v.amount)} back into your wallet.` : `We refunded ${aed(v.amount)}. It can take a few days to reach you.`),
};

export const TEMPLATE_VARS: Record<NotifyEvent, Var[]> = {
  order_created: [...COMMON, PLAN, fromPayload("days", "Days", "6"), fromPayload("startDate", "Start date", "Wed 9 Dec", day), fromPayload("total", "Order total", "AED 540.00", aed)],
  order_cancelled: [...COMMON, PLAN, CANCEL_NOTE],
  payment_received: [...COMMON, AMOUNT, PLAN],
  refund_issued: [...COMMON, AMOUNT, REFUND_NOTE],
  wallet_credited: [...COMMON, AMOUNT],
  holiday_declared: [...COMMON, fromPayload("dates", "Closed days", "Fri 25 Dec", dayList), fromPayload("movedTo", "New delivery days", "Sat 2 Jan", dayList)],
  holiday_removed: [...COMMON, fromPayload("dates", "Open days", "Fri 25 Dec", dayList)],
  ticket_created: [...COMMON, SUBJECT, HOW_TO_REPLY],
  ticket_reply: [...COMMON, SUBJECT, fromPayload("reply", "Our reply", "We are sending a fresh meal today."), HOW_TO_REPLY],
  ticket_resolved: [...COMMON, SUBJECT, HOW_TO_REPLY],
  payment_reminder: [...COMMON, PLAN, fromPayload("total", "Amount due","AED 540.00", aed)],
  renewal_reminder: [...COMMON, PLAN, fromPayload("endDate", "Last delivery", "Tue 15 Dec", day)],
  order_completed: [...COMMON, PLAN, fromPayload("endDate", "Last delivery", "Tue 15 Dec", day)],
  sign_in_code: [...COMMON, CODE],
  email_verification_code: [...COMMON, CODE],
  password_reset_code: [...COMMON, CODE],
  staff_invite: [...COMMON, fromPayload("inviterName", "Invited by", "Asha")],
  welcome: COMMON,
  announcement: [...COMMON, fromPayload("title", "Announcement title", "Closed on Friday"), fromPayload("body", "Announcement text", "We are closed on Friday for a festival.")],
  password_changed: COMMON,
};

export const DEFAULT_TEMPLATES: Record<NotifyEvent, Template> = {
  order_created: {
    subject: "Your {{kitchen}} order is booked",
    body: "Thank you for ordering with {{kitchen}}. Here is your order.",
    details: "Plan: {{planName}}\nDays: {{days}}\nStarts: {{startDate}}\nTotal: {{total}}",
  },
  order_cancelled: { subject: "Your {{kitchen}} order is cancelled", body: "Your {{planName}} order is cancelled. {{cancelNote}}", details: "Plan: {{planName}}" },
  payment_received: {
    subject: "We received {{amount}}",
    body: "Thank you. We received your payment.",
    details: "Amount: {{amount}}\nPlan: {{planName}}",
  },
  refund_issued: { subject: "Your refund of {{amount}}", body: "{{refundNote}}", details: "Refund: {{amount}}" },
  wallet_credited: { subject: "{{amount}} added to your wallet", body: "{{amount}} was added to your wallet. We can use it for your next order.", details: "Added: {{amount}}" },
  holiday_declared: {
    subject: "{{kitchen}} is closed on {{dates}}",
    body: "Our kitchen is closed on {{dates}}.\n\nYour meals for that day are now delivered on {{movedTo}}, at the end of your order.",
  },
  holiday_removed: { subject: "{{kitchen}} is open on {{dates}}", body: "Our kitchen is open on {{dates}} after all. Your delivery is back on that day." },
  ticket_created: { subject: "We have your request: {{subject}}", body: 'We logged your request "{{subject}}" and are looking into it.\n\n{{howToReply}}' },
  ticket_reply: { subject: "{{kitchen}} replied: {{subject}}", body: "{{reply}}\n\n{{howToReply}}" },
  ticket_resolved: { subject: "Resolved: {{subject}}", body: 'Your request "{{subject}}" is resolved.\n\n{{howToReply}}' },
  payment_reminder: {
    subject: "Your {{kitchen}} order is waiting for payment",
    body: "We have not received full payment for your {{planName}} order yet.\n\nIf you have already paid, thank you, and please ignore this note.",
    details: "Plan: {{planName}}\nAmount due: {{total}}",
  },
  renewal_reminder: {
    subject: "Your {{kitchen}} plan ends on {{endDate}}",
    body: "Your {{planName}} plan has its last delivery on {{endDate}}.\n\nCall or message us if you would like to keep your meals coming.",
    details: "Plan: {{planName}}\nLast delivery: {{endDate}}",
  },
  order_completed: {
    subject: "Thank you from {{kitchen}}",
    body: "Your {{planName}} plan finished on {{endDate}}. Thank you for eating with us.\n\nCall or message us if you would like to keep your meals coming.",
    details: "Plan: {{planName}}\nLast delivery: {{endDate}}",
  },
  sign_in_code: {
    subject: "Your {{kitchen}} sign-in code: {{code}}",
    body: "Enter this code to sign in to {{kitchen}}.\n\nIt expires soon. Didn't try to sign in? You can ignore this email.",
  },
  email_verification_code: {
    subject: "Your {{kitchen}} sign-in code: {{code}}",
    body: "Enter this code to confirm your email and finish creating your account.\n\nIt expires soon. Didn't create a {{kitchen}} account? You can ignore this email.",
  },
  password_reset_code: {
    subject: "Your {{kitchen}} reset-password code: {{code}}",
    body: "Enter this reset-password code to choose a new password.\n\nIt expires soon. Didn't ask for this? Ignore it, and your password stays the same.",
  },
  staff_invite: {
    subject: "{{inviterName}} invited you to {{kitchen}}",
    body: "{{inviterName}} invited you to {{kitchen}}. The link below signs you in and sets up your access.",
  },
  welcome: {
    subject: "Welcome to {{kitchen}}",
    body: "Thank you for joining {{kitchen}}. Home-style meals, cooked fresh every day.\n\nYou can see your plan and deliveries from your account.",
  },
  announcement: { subject: "{{title}}", body: "{{body}}" },
  password_changed: {
    subject: "Your {{kitchen}} password was changed",
    body: "The password on your {{kitchen}} account was just changed.\n\nIf this was not you, contact us straight away.",
  },
};

const VAR = /\{\{\s*(\w+)\s*\}\}/g;

/** What a template names that the event cannot fill, or "subject" / "body" when one is empty. Empty means it can be saved. */
export function templateProblems(event: NotifyEvent, t: Template): string[] {
  const empty = (["subject", "body"] as const).filter((k) => !t[k].trim());
  if (empty.length) return empty;
  const known = new Set(TEMPLATE_VARS[event].map((v) => v.key));
  const unknown = [...(t.subject + "\n" + t.body + "\n" + (t.details ?? "")).matchAll(VAR)].map((m) => m[1]!).filter((k) => !known.has(k));
  return [...new Set(unknown)];
}

/** Shown in the editor preview. Real mail fills the same keys from the order. */
export const sampleValues = (event: NotifyEvent): Record<string, string> => Object.fromEntries(TEMPLATE_VARS[event].map((v) => [v.key, v.sample]));

// A variable that no longer exists renders as nothing, never as braces.
const fill = (text: string, values: Record<string, string>) => text.replace(VAR, (_m, k: string) => values[k] ?? "");

const detailsOf = (event: NotifyEvent, t: Template) => t.details ?? DEFAULT_TEMPLATES[event].details ?? "";

/** The card's rows. A line without "Label:" is skipped; a row whose value fills to nothing is left out. */
export function detailRows(text: string, values: Record<string, string>): [string, string][] {
  return text.split("\n").flatMap((line) => {
    const at = line.indexOf(":");
    if (at < 1) return [];
    const label = line.slice(0, at).trim();
    const value = fill(line.slice(at + 1), values).trim();
    return label && value ? [[label, value] as [string, string]] : [];
  });
}

const paragraphs = (text: string) => text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

/** The editor's preview: the same filling as a real mail, with each variable's sample. */
export function previewTemplate(event: NotifyEvent, t: Template) {
  const values = sampleValues(event);
  return {
    subject: fill(t.subject, values).trim(),
    paragraphs: [`Hi ${values.name},`, ...paragraphs(fill(t.body, values))],
    rows: detailRows(detailsOf(event, t), values),
  };
}

// The heading above the staff-editable body: [eyebrow, title, accented last word].
const HEADING: Record<NotifyEvent, [string, string, string]> = {
  order_created: ["Order booked", "Your meals", "are booked."],
  order_cancelled: ["Order cancelled", "Your order", "is cancelled."],
  payment_received: ["Payment received", "Thank you,", "we got your payment."],
  refund_issued: ["Refund", "Your refund", "is on its way."],
  wallet_credited: ["Wallet", "Money added", "to your wallet."],
  holiday_declared: ["Kitchen closed", "Our kitchen", "takes a day off."],
  holiday_removed: ["Kitchen open", "We're cooking", "after all."],
  ticket_created: ["Support", "We have", "your request."],
  ticket_reply: ["Support", "We", "replied."],
  ticket_resolved: ["Support", "Your request", "is resolved."],
  payment_reminder: ["Payment pending", "Your payment", "is still pending."],
  renewal_reminder: ["Renewal", "Your plan", "ends soon."],
  order_completed: ["Plan finished", "Thank you,", "your plan is complete."],
  sign_in_code: ["Sign in", "Your code,", "fresh from the kitchen."],
  email_verification_code: ["Welcome", "Welcome", "to Ghar Ka."],
  password_reset_code: ["Password reset", "Reset", "your password."],
  staff_invite: ["Team invite", "Join the", "Ghar Ka team."],
  welcome: ["Welcome", "Glad you're", "here."],
  announcement: ["Announcement", "News from", "the kitchen."],
  password_changed: ["Security", "Your password", "was changed."],
};

export type MailAction = { code?: string; link?: { href: string; label: string } };
export function eventMail(event: NotifyEvent, vars: NotifyVars, to: { name: string; kitchen: Details }, own?: Template, action?: MailAction) {
  const { kitchen } = to;
  const name = kitchen.name || "Ghar Ka";
  const ctx: Ctx = { name: to.name, kitchen: name, phone: kitchen.phone ?? "" };
  const values = Object.fromEntries(TEMPLATE_VARS[event].map((v) => [v.key, v.value(vars, ctx)]));
  const t = own ?? DEFAULT_TEMPLATES[event];
  const footer = [name, kitchen.phone, [kitchen.address, kitchen.city].filter(Boolean).join(", ")].filter(Boolean);
  const body = [`Hi ${to.name},`, ...paragraphs(fill(t.body, values))];
  const [eb, lead, accent] = HEADING[event];
  const rows = detailRows(detailsOf(event, t), values);
  // The code or button sits after the first paragraph, so the closing "ignore this" line stays below it.
  const actionHtml = (action?.code ? code(action.code) : "") + (action?.link ? cta(action.link.href, action.link.label) : "");
  const actionText = [action?.code, action?.link?.href].filter(Boolean).join("\n");
  return {
    subject: fill(t.subject, values).trim(),
    html: layout({
      preview: body[1] ?? body[0]!,
      brand: name,
      body: eyebrow(eb) + title(lead, accent) + p(body[0]!) + (rows.length ? details(rows) : "") + body.slice(1, 2).map(p).join("") + actionHtml + body.slice(2).map(p).join(""),
      footer: { name, lines: footer.slice(1) as string[], reason: `You're receiving this because you have an account with ${name}.` },
    }),
    text: `${[body[0], rows.map(([k, v]) => `${k}: ${v}`).join("\n"), body[1], actionText, ...body.slice(2)].filter(Boolean).join("\n\n")}\n\n${footer.join("\n")}\n`,
  };
}
