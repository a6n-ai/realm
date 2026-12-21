import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import { getDb } from "../../db/client";
import { users } from "../../db/schema";
import type { Env } from "../../env";
import { withinLimit } from "../rate-limit";
import { requestIp } from "../runtime/platform";
import { siteOrgId } from "../site-org";
import { createDraftService } from "../unfinished/service";
import { checkCustomerOrigin } from "./actor";
import { createAuth } from "./index";
import { signUpSchema, type SignUpInput } from "./schemas";
import { verifyTurnstile } from "./turnstile";

export type SignUpResult = { ok: true } | { ok: false; code: "captcha" | "rate_limited" | "invalid" };

// The only unauthenticated write. Every account state answers { ok: true }, so it reveals nothing about an address.
export async function signUpCustomer(
  env: Env,
  input: SignUpInput,
  ip: string,
  verify: (token: string, ip: string) => Promise<boolean> = (token, from) => verifyTurnstile(env, token, from),
): Promise<SignUpResult> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { email, name, turnstileToken, draft } = parsed.data;
  if (!(await verify(turnstileToken, ip))) return { ok: false, code: "captcha" };
  const db = getDb(env);
  // IP first: a refused caller must not use up someone else's address allowance.
  if (!(await withinLimit(db, `signup:ip:${ip}`, 5)) || !(await withinLimit(db, `signup:email:${email}`, 3))) {
    return { ok: false, code: "rate_limited" };
  }
  const now = new Date();
  await db.insert(users).values({ id: newId("usr"), name: name || email, email, createdAt: now, updatedAt: now }).onConflictDoNothing({ target: users.email });
  await (await createAuth(env)).api.sendVerificationOTP({ body: { email, type: "sign-in" } });
  if (draft) {
    // After the bot check and the limits, so only a real request leaves a row; a failed save must not fail the sign-in.
    const org = await siteOrgId(db).catch(() => null);
    if (org) await createDraftService(db, org).saveGuest(email, name, draft).catch(() => {});
  }
  return { ok: true };
}

export async function signUpFromRequest(
  env: Env,
  headers: Headers,
  input: SignUpInput,
  verify?: (token: string, ip: string) => Promise<boolean>,
): Promise<SignUpResult> {
  checkCustomerOrigin(env, headers);
  // Requests without the edge header share one bucket rather than going unlimited.
  return signUpCustomer(env, input, requestIp(headers) ?? "unknown", verify);
}
