import type { Mailer } from "./mailer";
import { codeName } from "./templates";

export const consoleMailer: Mailer = {
  async sendSignInCode(to, code, type) {
    console.info(`[mail] ${codeName(type)} for ${to}: ${code}`);
  },
  async sendInvite(to, link) {
    console.info(`[mail] invite for ${to}: ${link}`);
    return { ok: true, messageId: `console:${Date.now()}` };
  },
  async sendEvent(mail) {
    console.info(`[mail] ${mail.event} for ${mail.to}: ${mail.subject}`);
    return { status: "sent" as const, messageId: `console:${Date.now()}` };
  },
  async statusByKeys(keys) {
    return Object.fromEntries(keys.map((k) => [k, "sent" as const]));
  },
};
