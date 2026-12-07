import type { PlanType } from "@/db/schema/enums";
import { planTypeForHost } from "@/lib/routing/apex";
import { MODE_COOKIE, parseMode } from "./cookie";

const under = (route: string, base: string) => route === base || route.startsWith(`${base}/`);

export const isRenewRoute = (route: string) => under(route, "/me/renew");

/**
 * The template a page shows. The cookie wins on /subscribe and /checkout. On /me it wins only while the
 * customer has an order (not cancelled; pending, unpaid and waitlisted count) on that template, else the host
 * decides. With no cookie the host decides. `?mode=` only sets the cookie; it is not a step here.
 * `orders` are the templates of the customer's non-cancelled orders; null when signed out.
 * /me/renew also follows the cookie when its template is in `open` (has a plan to sell), orders or not: a
 * customer may start their first plan of the other template there. Without `open` that rule is off.
 */
export function resolveMode(
  host: string | null | undefined,
  cookies: { get(name: string): { value: string } | undefined },
  orders: readonly PlanType[] | null,
  route: string,
  open?: readonly PlanType[],
): PlanType {
  const fromHost = planTypeForHost(host);
  const cookie = parseMode(cookies.get(MODE_COOKIE)?.value);
  // On /me a customer whose only orders sit on the other template would land on an empty page; show theirs.
  const onlyOther = orders?.length && !orders.includes(fromHost) && orders.every((t) => t === orders[0]) ? orders[0]! : null;
  if (!cookie) return under(route, "/me") && onlyOther ? onlyOther : fromHost;
  if (under(route, "/subscribe") || under(route, "/checkout")) return cookie;
  if (isRenewRoute(route) && open?.includes(cookie)) return cookie;
  if (under(route, "/me")) return orders?.includes(cookie) ? cookie : onlyOther ?? fromHost;
  return fromHost;
}
