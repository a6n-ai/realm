import type { OtpType } from "@foundry/auth/tanstack";
import { eventMail } from "../notify/templates";
import type { Details } from "../organization/schemas";
import { codeEvent } from "./account";

// The built-in mails, for senders that have no kitchen to read a template from.
const NOBODY = { name: "there", kitchen: {} as Details };

export const inviteMail = (link: string, inviterName: string) =>
  eventMail("staff_invite", { inviterName }, NOBODY, undefined, { link: { href: link, label: "Accept invitation" } });

export const codeName = (type?: OtpType) => (type === "forget-password" ? "reset-password code" : "sign-in code");

export const signInCodeMail = (otp: string, type?: OtpType) => eventMail(codeEvent(type), { code: otp }, NOBODY, undefined, { code: otp });
