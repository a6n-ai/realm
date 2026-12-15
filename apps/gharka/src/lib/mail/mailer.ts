import type { OtpType } from "@foundry/auth/tanstack";
import type { Env } from "../../env";
import type { Rendered } from "./account";
import { consoleMailer } from "./console-mailer";
import { memoryMailer } from "./memory-mailer";
import { RelayMailer } from "./relay-mailer";

// "unknown": Relay returned no status for the key, or the status lookup failed.
export type InviteStatus = "queued" | "sent" | "delivered" | "bounced" | "failed" | "suppressed" | "unknown";

export type EventMail = { to: string; event: string; subject: string; html: string; text: string; idempotencyKey: string };

export interface Mailer {
  /** Throws when Relay did not take the message; the outbox retries it. */
  sendEvent(mail: EventMail): Promise<{ status: "queued" | "sent" | "failed" | "suppressed"; messageId: string }>;
  /** `rendered` is the kitchen's own wording; without it the built-in mail goes out. */
  sendSignInCode(to: string, code: string, type?: OtpType, rendered?: Rendered): Promise<void>;
  sendInvite(
    to: string,
    link: string,
    inviterName: string,
    idempotencyKey: string,
    rendered?: Rendered,
  ): Promise<{ ok: boolean; messageId?: string; error?: string }>;
  statusByKeys(keys: string[]): Promise<Record<string, InviteStatus>>;
}

export class MailUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailUnavailableError";
  }
}

export function mailerFor(env: Pick<Env, "MAILER" | "RELAY" | "RELAY_API_KEY">): Mailer {
  switch (env.MAILER) {
    case "relay":
      if (!env.RELAY) throw new MailUnavailableError("RELAY binding missing");
      if (!env.RELAY_API_KEY) throw new MailUnavailableError("RELAY_API_KEY missing");
      return new RelayMailer(env.RELAY, env.RELAY_API_KEY);
    case "console":
      return consoleMailer;
    case "memory":
      return memoryMailer;
    default:
      throw new MailUnavailableError(`unknown MAILER: ${env.MAILER ?? "(unset)"}`);
  }
}

export type { RelayRpcLike } from "./relay-mailer";
