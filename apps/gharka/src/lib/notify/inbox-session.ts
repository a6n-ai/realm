import { sql } from "drizzle-orm";
import type { Env } from "../../env";
import { getSession } from "../auth/session";
import { depsFor } from "../deps";
import { siteOrgId } from "../site-org";

/** The bell's account, from the session cookie only. The kitchen is the site's own; no request value names a person or a tenant. */
export async function inboxSession(env: Env, headers: Headers) {
  const user = await getSession(env, headers);
  if (!user) return null;
  const { db } = depsFor(env);
  const org = await siteOrgId(db);
  if (!org) return null;
  const [row] = await db.all<{ created_at: number }>(sql`SELECT created_at FROM users WHERE id = ${user.id}`);
  return row ? { db, session: { subject: user.id, tenant: org, accountCreatedAt: row.created_at } } : null;
}
