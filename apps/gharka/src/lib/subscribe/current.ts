import type { Env } from "../../env";
import { getSession } from "../auth/session";
import { depsFor } from "../deps";
import { siteOrgId } from "../site-org";
import { linkCustomer } from "./customer";

/** Who is asking, from the session cookie only: no input names a customer. Links the account on the first visit. */
export async function currentCustomer(env: Env, headers: Headers) {
  const user = await getSession(env, headers);
  const db = depsFor(env).db;
  const org = user && (await siteOrgId(db));
  if (!user || !org) return null;
  const link = await linkCustomer(db, org, user);
  return { user, db, org, link };
}
