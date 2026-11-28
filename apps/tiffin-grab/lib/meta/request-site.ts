import { cookies, headers } from "next/headers";
import { siteForPlanType, type Brand } from "@/lib/brand";
import { resolveMode } from "@/lib/mode/resolve";

/**
 * The site the visitor's request belongs to: health.* is HealthGrab, and on app.* the mode cookie decides
 * on /subscribe and /checkout. The route is the page that sent the call (Referer), as an action or beacon
 * carries no route of its own.
 */
export async function requestSite(): Promise<Brand> {
  const [h, jar] = await Promise.all([headers(), cookies()]);
  let route = "/";
  try {
    route = new URL(h.get("referer") ?? "", "http://x").pathname;
  } catch {}
  return siteForPlanType(resolveMode(h.get("host"), jar, null, route));
}
