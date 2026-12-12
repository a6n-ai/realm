import type { Details } from "../organization/schemas";
import type { NotifyEvent, NotifyVars } from "./outbox";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const aed = (fils: unknown) => `AED ${(Number(fils) / 100).toFixed(2)}`;
const day = (iso: unknown) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${String(iso)}T00:00:00Z`));
const dayList = (v: unknown) => (Array.isArray(v) ? v.map(day).join(", ") : day(v));

// Gharka's address only sends, so a ticket mail says how to answer.
const answer = (phone: string) => `To answer, call or message us${phone ? ` on ${phone}` : ""}. Replies to this email are not read.`;

type Copy = (v: NotifyVars, kitchen: string, phone: string) => { subject: string; lines: string[] };

const COPY: Record<NotifyEvent, Copy> = {
  order_created: (v, kitchen) => ({
    subject: `Your ${kitchen} order is booked`,
    lines: [`${v.planName}, ${v.days} days, starting ${day(v.startDate)}.`, `Order total: ${aed(v.total)}.`],
  }),
  order_cancelled: (v, kitchen) => ({
    subject: `Your ${kitchen} order is cancelled`,
    lines: [`Your ${v.planName} order is cancelled. ${v.waiting ? "No deliveries were booked." : "Meals that were already past their cutoff are still delivered."}`],
  }),
  payment_received: (v) => ({
    subject: `We received ${aed(v.amount)}`,
    lines: [`Thank you. We received ${aed(v.amount)} for your ${v.planName} order.`],
  }),
  refund_issued: (v) => ({
    subject: `Your refund of ${aed(v.amount)}`,
    lines: [v.toWallet ? `We put ${aed(v.amount)} back into your wallet.` : `We refunded ${aed(v.amount)}. It can take a few days to reach you.`],
  }),
  wallet_credited: (v) => ({
    subject: `${aed(v.amount)} added to your wallet`,
    lines: [`${aed(v.amount)} was added to your wallet. We can use it for your next order.`],
  }),
  holiday_declared: (v, kitchen) => ({
    subject: `${kitchen} is closed on ${dayList(v.dates)}`,
    lines: [`Our kitchen is closed on ${dayList(v.dates)}.`, `Your meals for that day are now delivered on ${dayList(v.movedTo)}, at the end of your order.`],
  }),
  holiday_removed: (v, kitchen) => ({
    subject: `${kitchen} is open on ${dayList(v.dates)}`,
    lines: [`Our kitchen is open on ${dayList(v.dates)} after all. Your delivery is back on that day.`],
  }),
  ticket_created: (v, _kitchen, phone) => ({
    subject: `We have your request: ${v.subject}`,
    lines: [`We logged your request "${v.subject}" and are looking into it.`, answer(phone)],
  }),
  ticket_reply: (v, kitchen, phone) => ({
    subject: `${kitchen} replied: ${v.subject}`,
    lines: [String(v.reply), answer(phone)],
  }),
  ticket_resolved: (v, _kitchen, phone) => ({
    subject: `Resolved: ${v.subject}`,
    lines: [`Your request "${v.subject}" is resolved.`, answer(phone)],
  }),
};

export function eventMail(event: NotifyEvent, vars: NotifyVars, to: { name: string; kitchen: Details }) {
  const { kitchen } = to;
  const name = kitchen.name || "Gharka";
  const { subject, lines } = COPY[event](vars, name, kitchen.phone ?? "");
  const footer = [name, kitchen.phone, [kitchen.address, kitchen.city].filter(Boolean).join(", ")].filter(Boolean);
  const body = [`Hi ${to.name},`, ...lines];
  return {
    subject,
    html: `${body.map((l) => `<p>${esc(l).replace(/\n/g, "<br>")}</p>`).join("")}<p style="color:#666;font-size:13px">${footer.map(esc).join("<br>")}</p>`,
    text: `${body.join("\n\n")}\n\n${footer.join("\n")}\n`,
  };
}
