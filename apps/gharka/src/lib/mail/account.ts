import type { OtpType } from "@foundry/auth/tanstack";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { loadTemplates } from "../notify/template-service";
import type { NotifyEvent, NotifyVars } from "../notify/outbox";
import { eventMail, type MailAction } from "../notify/templates";
import type { Details } from "../organization/schemas";
import { readDetails } from "../organization/service";

export type Rendered = { subject: string; html: string; text: string };
export type AccountEvent = Extract<NotifyEvent, "sign_in_code" | "email_verification_code" | "password_reset_code" | "staff_invite" | "welcome" | "password_changed">;

export function codeEvent(type?: OtpType): AccountEvent {
  if (type === "forget-password") return "password_reset_code";
  if (type === "email-verification") return "email_verification_code";
  return "sign_in_code";
}

// An address that is both a customer and staff takes the customer's kitchen: the code is for the public sign-in.
async function kitchenFor(db: CrmDb, email: string): Promise<string | null> {
  const e = email.toLowerCase();
  const [c] = await db.all<{ org: string }>(sql`SELECT organization_id AS org FROM customers WHERE lower(email) = ${e} ORDER BY created_at LIMIT 1`);
  if (c) return c.org;
  const [m] = await db.all<{ org: string }>(
    sql`SELECT m.organization_id AS org FROM members m JOIN users u ON u.id = m.user_id WHERE lower(u.email) = ${e} ORDER BY m.created_at DESC LIMIT 1`,
  );
  return m?.org ?? null;
}

/** Never throws: a code or invite must go out even when the template read fails. */
export async function renderAccountMail(
  db: CrmDb,
  event: AccountEvent,
  i: { email: string; vars: NotifyVars; action?: MailAction; name?: string; org?: string },
): Promise<Rendered> {
  const name = i.name ?? "there";
  const builtIn = () => eventMail(event, i.vars, { name, kitchen: {} as Details }, undefined, i.action);
  try {
    const org = i.org ?? (await kitchenFor(db, i.email));
    if (!org) return builtIn();
    const own = (await loadTemplates(db, org)).get(event);
    return eventMail(event, i.vars, { name, kitchen: await readDetails(db, org) }, own, i.action);
  } catch (e) {
    console.error("account mail template failed, sending built-in text", e);
    return builtIn();
  }
}
