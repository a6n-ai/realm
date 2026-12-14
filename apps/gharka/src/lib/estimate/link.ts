import { assertInAppPath, makeCode, normalizeCode } from "@foundry/shortlinks/code";
import { eq } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { shortLinks } from "../../db/schema";
import type { Actor } from "../auth/actor";
import type { EstimateChoices } from "./schemas";

const PLAN = "/plan?";
const isClash = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as { cause?: unknown })?.cause ?? e));

/** Stores a link to the plan builder filled in with these picks, and returns its code. */
export async function createEstimateLink(db: CrmDb, organizationId: string, { plan, portion, meals, period, set, count, start, end }: EstimateChoices, actor: Actor, code = makeCode): Promise<string> {
  const target = PLAN + new URLSearchParams({ plan, portion, meals, ...(period && { period }), ...(set && { set }), ...(count && { n: String(count) }), ...(start && end && { start, end }), step: "3" });
  for (let attempt = 1; ; attempt++) {
    const next = code();
    try {
      await db.insert(shortLinks).values({ organizationId, code: next, target, createdBy: actor.userId });
      return next;
    } catch (e) {
      if (attempt === 5 || !isClash(e)) throw e;
    }
  }
}

export async function resolveEstimateLink(db: CrmDb, rawCode: string): Promise<string | null> {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  const [row] = await db.select({ target: shortLinks.target }).from(shortLinks).where(eq(shortLinks.code, code)).limit(1);
  if (!row) return null;
  try {
    const path = assertInAppPath(row.target);
    // assertInAppPath can hand back "//host" for "/.//x", so only the plan builder is followed.
    return path.startsWith(PLAN) ? path : null;
  } catch {
    return null;
  }
}
