import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import { getDb, type CrmDb } from "../../db/client";
import { rateLimits, users } from "../../db/schema";
import type { Env } from "../../env";
import { requestIp } from "../runtime/platform";
import { siteOrgId } from "../site-org";
import { createDraftService } from "../unfinished/service";
import { checkCustomerOrigin } from "./actor";
import { createAuth } from "./index";
import { signUpSchema, type SignUpInput } from "./schemas";
import { verifyTurnstile } from "./turnstile";

export type SignUpResult = { ok: true } | { ok: false; code: "captcha" | "rate_limited" | "invalid" };

const HOUR = 3_600_000;

// One atomic upsert, so concurrent requests cannot both take the last slot. last_request holds the window's END:
// Better Auth shares this table and deletes rows older than its own longest window (10 minutes).
async function withinLimit(db: CrmDb, key: string, max: number): Promise<boolean> {
  const now = Date.now();
  const expired = sql`${rateLimits.lastRequest} <= ${now}`;
  const [row] = await db
    .insert(rateLimits)
    .values({ id: newId("rlm"), key, count: 1, lastRequest: now + HOUR })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        lastRequest: sql`case when ${expired} then ${now + HOUR} else ${rateLimits.lastRequest} end`,
      },
    })
    .returning({ count: rateLimits.count });
  return row!.count <= max;
}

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
