import { cookies, headers } from "@/lib/web/headers";
import { redirect } from "@/lib/web/navigation";
import { customerFunnelUserId } from "@/lib/account/funnel-entry";
import { formKind } from "@/lib/health-form/meal-form";
import { resolveMode } from "@/lib/mode/resolve";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { loadCheckoutProps } from "./load-props";

/** No guest checkout: every order needs a signed-in owner (payment proof upload on /activate is owner-only). */
export async function checkoutPageData() {
  if ((await customerFunnelUserId()) == null) redirect("/subscribe");
  const props = await loadCheckoutProps(await resolveRequestOrg());
  // The Health look (globals.css) keys on this marker inside data-mode="healthy"; the cookie wins on /checkout.
  const health = formKind(resolveMode((await headers()).get("host"), await cookies(), null, "/checkout")) === "health";
  return { props, health };
}
