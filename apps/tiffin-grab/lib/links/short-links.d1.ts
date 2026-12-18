import { eq } from "drizzle-orm";
import { assertInAppPath, makeCode, normalizeCode } from "@foundry/shortlinks";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

const MAX_TRIES = 5;

/** A short /q/ code for an in-app path. The foundry service is written for Postgres, so D1 takes the same rules (code alphabet, in-app targets only) here. */
export async function createShortLinkD1(db: Db, input: { target: string; createdBy?: string | null }): Promise<string> {
  const target = assertInAppPath(input.target);
  for (let i = 0; i < MAX_TRIES; i++) {
    const code = makeCode();
    const rows = await db
      .insert(s.shortLinks)
      .values({ code, target, createdBy: input.createdBy ?? null } as never)
      .onConflictDoNothing({ target: s.shortLinks.code })
      .returning({ code: s.shortLinks.code });
    if (rows.length) return code;
  }
  throw new Error("could not allocate a short link code");
}

export async function resolveShortLinkD1(db: Db, rawCode: string): Promise<string | null> {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  const [row] = await db.select({ target: s.shortLinks.target }).from(s.shortLinks).where(eq(s.shortLinks.code, code)).limit(1);
  return row ? assertInAppPath(row.target) : null;
}
