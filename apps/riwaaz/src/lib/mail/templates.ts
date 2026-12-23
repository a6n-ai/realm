import type { OtpType } from "@foundry/auth/tanstack";
import { code, cta, eyebrow, layout, note, p, title } from "./layout";

const ACCOUNT_FOOTER = { name: "Ribbons & Riwaaz", lines: ["Gifts, hampers and flowers, made with care."], reason: "You're receiving this account email from Ribbons & Riwaaz." };

export function inviteMail(link: string, inviterName: string) {
  const lead = `${inviterName} invited you to Ribbons & Riwaaz. The link below signs you in and sets up your access.`;
  return {
    subject: `${inviterName} invited you to Ribbons & Riwaaz`,
    html: layout({
      preview: `${inviterName} invited you to join Ribbons & Riwaaz.`,
      brand: "Ribbons & Riwaaz",
      body: eyebrow("Team invite") + title("Join the", "Ribbons & Riwaaz team.") + p(lead) + cta(link, "Accept invitation"),
      footer: ACCOUNT_FOOTER,
    }),
    text: `${inviterName} invited you to Ribbons & Riwaaz.\n\nAccept the invite: ${link}\n`,
  };
}

export const codeName = (type?: OtpType) => (type === "forget-password" ? "reset-password code" : "sign-in code");

// One code mail per purpose: sign-in (login), email-verification (signup), forget-password (reset).
const CODE_COPY: Record<string, { eyebrow: string; lead: string; accent: string; intro: string; ignore: string }> = {
  "sign-in": { eyebrow: "Sign in", lead: "Your code,", accent: "wrapped with care.", intro: "Enter this code to sign in to Ribbons & Riwaaz.", ignore: "Didn't try to sign in? You can ignore this email." },
  "email-verification": {
    eyebrow: "Welcome",
    lead: "Welcome",
    accent: "to Ribbons & Riwaaz.",
    intro: "Enter this code to confirm your email and finish creating your account.",
    ignore: "Didn't create a Ribbons & Riwaaz account? You can ignore this email.",
  },
  "forget-password": {
    eyebrow: "Password reset",
    lead: "Reset",
    accent: "your password.",
    intro: "Enter this code to choose a new password.",
    ignore: "Didn't ask for this? Ignore it, and your password stays the same.",
  },
};

export function signInCodeMail(otp: string, type?: OtpType) {
  const name = codeName(type);
  const c = CODE_COPY[type ?? "sign-in"] ?? CODE_COPY["sign-in"]!;
  return {
    subject: `Your Ribbons & Riwaaz ${name}: ${otp}`,
    html: layout({
      preview: `Your Ribbons & Riwaaz ${name} is ${otp}. It expires soon.`,
      brand: "Ribbons & Riwaaz",
      body: eyebrow(c.eyebrow) + title(c.lead, c.accent) + p(c.intro) + code(otp) + note(`It expires soon. ${c.ignore}`),
      footer: ACCOUNT_FOOTER,
    }),
    text: `Your Ribbons & Riwaaz ${name} is ${otp}.\n\nIt expires soon. If you did not ask for it, ignore this email.\n`,
  };
}
