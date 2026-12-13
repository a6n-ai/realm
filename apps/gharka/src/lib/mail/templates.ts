import type { OtpType } from "@foundry/auth/tanstack";
import { code, cta, eyebrow, layout, note, p, title } from "./layout";

const ACCOUNT_FOOTER = { name: "Ghar Ka", lines: ["Home-style meals, cooked fresh every day."], reason: "You're receiving this account email from Ghar Ka." };

export function inviteMail(link: string, inviterName: string) {
  const lead = `${inviterName} invited you to Ghar Ka. The link below signs you in and sets up your access.`;
  return {
    subject: `${inviterName} invited you to Ghar Ka`,
    html: layout({
      preview: `${inviterName} invited you to join Ghar Ka.`,
      brand: "Ghar Ka",
      body: eyebrow("Team invite") + title("Join the", "Ghar Ka team.") + p(lead) + cta(link, "Accept invitation"),
      footer: ACCOUNT_FOOTER,
    }),
    text: `${inviterName} invited you to Ghar Ka.\n\nAccept the invite: ${link}\n`,
  };
}

export const codeName = (type?: OtpType) => (type === "forget-password" ? "reset-password code" : "sign-in code");

// One code mail per purpose: sign-in (login), email-verification (signup), forget-password (reset).
const CODE_COPY: Record<string, { eyebrow: string; lead: string; accent: string; intro: string; ignore: string }> = {
  "sign-in": { eyebrow: "Sign in", lead: "Your code,", accent: "fresh from the kitchen.", intro: "Enter this code to sign in to Ghar Ka.", ignore: "Didn't try to sign in? You can ignore this email." },
  "email-verification": {
    eyebrow: "Welcome",
    lead: "Welcome",
    accent: "to Ghar Ka.",
    intro: "Enter this code to confirm your email and finish creating your account.",
    ignore: "Didn't create a Ghar Ka account? You can ignore this email.",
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
    subject: `Your Ghar Ka ${name}: ${otp}`,
    html: layout({
      preview: `Your Ghar Ka ${name} is ${otp}. It expires soon.`,
      brand: "Ghar Ka",
      body: eyebrow(c.eyebrow) + title(c.lead, c.accent) + p(c.intro) + code(otp) + note(`It expires soon. ${c.ignore}`),
      footer: ACCOUNT_FOOTER,
    }),
    text: `Your Ghar Ka ${name} is ${otp}.\n\nIt expires soon. If you did not ask for it, ignore this email.\n`,
  };
}
