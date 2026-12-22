import { and, eq } from "drizzle-orm";
import { createLogger } from "@foundry/commons/logger";
import type { OtpType } from "@foundry/auth";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { BRAND_NAME } from "@/lib/brand";
import { noticeStatementsD1, type NoticeInput } from "@/lib/notifications/enqueue.d1";

import { linkCapture } from "./link-capture";
import { sealCode } from "./magic-code";
import { allowOtpTo } from "./otp-throttle.d1";

const log = createLogger("auth-otp");
const CUSTOMER_INVITATION_EVENT = "customer_invitation";

/** One mail to an address, queued to Relay. These go to people with no account yet (or a not-yet-verified address), so they name the address, not a user. */
async function mail(db: Db, n: NoticeInput & { recipientEmail: string }): Promise<void> {
  const stmts = await noticeStatementsD1(db, n);
  if (stmts.length) await db.batch(stmts as never);
}

export async function sendAuthOtp(db: Db, email: string, otp: string, type: OtpType, ip: string | null = null): Promise<void> {
  // Over the cap: drop silently. Throwing would turn into an error only known accounts can produce (unknown addresses never reach here), leaking existence.
  if (!(await allowOtpTo(db, email, ip))) {
    log.warn({ domain: email.split("@")[1] ?? null, type }, "otp send dropped: per-address cap");
    return;
  }
  const event = type === "forget-password" ? "email_otp_password_reset" : "email_otp_verification";
  await mail(db, {
    event, recipientEmail: email, title: `Your ${BRAND_NAME} verification code`, body: "", data: { otp, magicToken: sealCode(otp) },
    // Scoped by the code itself (fresh per request): only guards an accidental double-invoke of the same code, never blocks a new one.
    dedupeKey: `${event}:${email.toLowerCase()}:${otp}`,
  });
}

/** Explicit recipientEmail, not a user: better-auth may be reverifying an address that is not yet users.email. */
export async function sendVerification(db: Db, user: { email?: string | null }, url: string): Promise<void> {
  if (!user.email) return;
  await mail(db, {
    event: "email_verification_link", recipientEmail: user.email, title: `Verify your ${BRAND_NAME} email`, body: "", data: { url },
    // Scoped by url (a fresh token each call, a resend included): dedupes an accidental double-invoke of one token, never a genuine resend.
    dedupeKey: `email_verification_link:${user.email.toLowerCase()}:${url}`,
  });
}

/** `sendKey` must change per real send: better-auth's resend reuses the invitation id, and a key of just the email silently sent nothing. */
export async function sendStaffInvitation(db: Db, input: { email: string; role: string; inviteUrl: string; sendKey: string }): Promise<void> {
  await mail(db, {
    event: "staff_invitation", recipientEmail: input.email, title: `You've been invited to ${BRAND_NAME}`,
    // Used only when the staff_invitation template row is missing: an empty body mailed an invite with no link.
    body: `You've been invited to join the ${BRAND_NAME} team as ${input.role}. Accept here (the link signs you in): ${input.inviteUrl}`,
    data: { role: input.role, inviteUrl: input.inviteUrl },
    dedupeKey: `staff_invitation:${input.email.toLowerCase()}:${input.sendKey}`,
  });
}

/** Links without our metadata are refused. The url's single-use token doubles as the dedupe key. */
export async function sendInviteLinkEmail(db: Db, email: string, url: string, metadata: unknown): Promise<void> {
  const meta = metadata as InviteLinkMetadata | undefined;
  const capture = linkCapture.getStore();
  if (capture) {
    capture.url = url;
    return;
  }
  if (meta?.kind === "staff_invite") return sendStaffInvitation(db, { email, role: meta.role, inviteUrl: url, sendKey: url });
  if (meta?.kind === "customer_invite") {
    return mail(db, {
      event: CUSTOMER_INVITATION_EVENT, recipientEmail: email, title: `Welcome to ${BRAND_NAME}`,
      body: `Your ${BRAND_NAME} account is ready. Open it here (the link signs you in and works once, for 7 days): ${url}`,
      data: { url }, dedupeKey: `${CUSTOMER_INVITATION_EVENT}:${email.toLowerCase()}:${url}`,
    });
  }
  if (meta?.kind === "payment_reminder") {
    return mail(db, {
      event: "payment_reminder", recipientEmail: email, title: `Payment pending for your ${BRAND_NAME} order`,
      body: `Your payment of ${meta.payment.amount} is still pending. Sign in and upload your payment screenshot: ${url}`,
      data: { payment: { ...meta.payment, url } }, dedupeKey: `payment_reminder:${email.toLowerCase()}:${url}`,
    });
  }
  throw new Error("magic link requested without invite metadata");
}

export async function notifyPasswordChanged(db: Db, email: string | null | undefined): Promise<void> {
  if (!email) return;
  await mail(db, { event: "password_changed", recipientEmail: email, title: `Your ${BRAND_NAME} password was changed`, body: "", data: {} });
}

/** The just-created session already carries this IP, so one match means a new device. No IP: skip. */
export async function notifyNewLoginIfNewDevice(db: Db, params: { userId: string; email?: string | null; ip?: string | null; userAgent?: string | null }): Promise<void> {
  const { email, ip } = params;
  if (!email || !ip) return;
  const priorSameIp = await db.select({ id: s.session.id }).from(s.session).where(and(eq(s.session.userId, params.userId), eq(s.session.ipAddress, ip))).limit(2);
  if (priorSameIp.length > 1) return;
  await mail(db, { event: "new_login_alert", recipientEmail: email, title: `New sign-in to your ${BRAND_NAME} account`, body: "", data: { when: new Date().toISOString(), ip, userAgent: params.userAgent ?? "" } });
}

export type PaymentReminderVars = { amount: string; orderCode: string; customerName: string; method: string; instructions: string; action: string };

export type InviteLinkMetadata =
  | { kind: "staff_invite"; role: string }
  | { kind: "customer_invite" }
  | { kind: "payment_reminder"; payment: PaymentReminderVars };
