import { deleteCookie, getCookie } from "@tanstack/react-start/server";
import type { Env } from "../../env";
import { getSession } from "../auth/session";
import { claimReferral, REF_COOKIE, refScope } from "../coins/referral-cookie";
import { depsFor } from "../deps";
import { siteOrgId } from "../site-org";
import { linkCustomer, linkedId } from "./customer";

/** Who is asking, from the session cookie only: no input names a customer. Links the account on the first visit. */
export async function currentCustomer(env: Env, headers: Headers) {
  const user = await getSession(env, headers);
  const db = depsFor(env).db;
  const org = user && (await siteOrgId(db));
  if (!user || !org) return null;
  const link = await linkCustomer(db, org, user);
  const code = getCookie(REF_COOKIE);
  if (link.ok && code && (await claimReferral(db, org, link.customerId, code))) deleteCookie(REF_COOKIE, refScope(env.PUBLIC_URL));
  return { user, db, org, link };
}

// Support: the customer id always comes from the session link, and a ticket that is not theirs answers as if it did not exist.
export async function linkedCustomer(env: Env, headers: Headers) {
  const user = await getSession(env, headers);
  const db = depsFor(env).db;
  const org = user && (await siteOrgId(db));
  const customerId = org && (await linkedId(db, org, user.id));
  return org && customerId ? { db, org, customerId, user } : null;
}
