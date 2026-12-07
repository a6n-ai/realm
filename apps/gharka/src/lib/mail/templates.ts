import type { OtpType } from "@foundry/auth/tanstack";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function inviteMail(link: string, inviterName: string) {
  return {
    subject: `${inviterName} invited you to Gharka`,
    html: `<p>${esc(inviterName)} invited you to Gharka.</p><p><a href="${esc(link)}">Accept the invite</a></p><p>If the button does not work, open this link: ${esc(link)}</p>`,
    text: `${inviterName} invited you to Gharka.\n\nAccept the invite: ${link}\n`,
  };
}

export const codeName = (type?: OtpType) => (type === "forget-password" ? "reset-password code" : "sign-in code");

export function signInCodeMail(code: string, type?: OtpType) {
  const name = codeName(type);
  return {
    subject: `Your Gharka ${name}: ${code}`,
    html: `<p>Your Gharka ${name} is <strong>${esc(code)}</strong>.</p><p>It expires soon. If you did not ask for it, ignore this email.</p>`,
    text: `Your Gharka ${name} is ${code}.\n\nIt expires soon. If you did not ask for it, ignore this email.\n`,
  };
}
