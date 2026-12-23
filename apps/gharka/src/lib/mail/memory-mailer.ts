import type { OtpType } from "@foundry/auth/tanstack";
import type { EventMail, Mailer } from "./mailer";

export type SentMail =
  | { kind: "code"; to: string; code: string; type?: OtpType }
  | { kind: "invite"; to: string; link: string; inviterName: string; idempotencyKey: string }
  | ({ kind: "event" } & EventMail);

export function createMemoryMailer(): Mailer & {
  sent: SentMail[];
  lastCode(email: string): string | undefined;
  failInvites(fail: boolean, error?: string): void;
  failEvents(fail: boolean): void;
} {
  const sent: SentMail[] = [];
  let failing = false;
  let failingEvents = false;
  let failure = "memory mailer: invite failure";
  return {
    sent,
    lastCode(email) {
      for (let i = sent.length - 1; i >= 0; i--) {
        const m = sent[i]!;
        if (m.kind === "code" && m.to === email) return m.code;
      }
      return undefined;
    },
    failInvites(fail, error = "memory mailer: invite failure") {
      failing = fail;
      failure = error;
    },
    async sendSignInCode(to, code, type) {
      sent.push({ kind: "code", to, code, type });
    },
    async sendInvite(to, link, inviterName, idempotencyKey) {
      if (failing) return { ok: false, error: failure };
      sent.push({ kind: "invite", to, link, inviterName, idempotencyKey });
      return { ok: true, messageId: `mem_${sent.length}` };
    },
    failEvents(fail) {
      failingEvents = fail;
    },
    async sendEvent(mail) {
      if (failingEvents) throw new Error("memory mailer: event failure");
      sent.push({ kind: "event", ...mail });
      return { status: "sent", messageId: `mem_${sent.length}` };
    },
    async statusByKeys(keys) {
      return Object.fromEntries(keys.map((k) => [k, "sent" as const]));
    },
  };
}

export const memoryMailer = createMemoryMailer();
