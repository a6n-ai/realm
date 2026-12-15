import type { CrmDb } from "../../db/client";
import type { Env } from "../../env";
import { renderAccountMail } from "../mail/account";
import { mailerFor } from "../mail/mailer";

type Who = { id: string; email: string; name: string };

/** Sent after the response, so a mail problem is logged and never fails a sign-in or a reset. */
export async function sendAccountEvent(env: Env, db: CrmDb, event: "welcome" | "password_changed", who: Who): Promise<void> {
  try {
    const rendered = await renderAccountMail(db, event, { email: who.email, name: who.name, vars: {} });
    // A welcome goes once per account; a password change is a new fact each time.
    const key = event === "welcome" ? `welcome:${who.id}` : `password_changed:${who.id}:${Date.now()}`;
    await mailerFor(env).sendEvent({ to: who.email, event, ...rendered, idempotencyKey: key });
  } catch (e) {
    console.error(`${event} mail failed`, e);
  }
}
