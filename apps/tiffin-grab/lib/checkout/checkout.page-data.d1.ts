import { cookies, headers } from "@/lib/web/headers";
import { redirect } from "@/lib/web/navigation";
import { customerFunnelUserIdD1 } from "@/lib/account/funnel-entry.d1";
import { formKind } from "@/lib/health-form/meal-form";
import { resolveMode } from "@/lib/mode/resolve";
import { loadCheckoutProps } from "@/lib/wire/checkout.d1";

/** No guest checkout: every order needs a signed-in owner (payment proof upload on /activate is owner-only). `orgId` is the client the front door resolved. */
export async function checkoutPageDataD1(orgId: string | null) {
  if ((await customerFunnelUserIdD1()) == null) redirect("/subscribe");
  const props = await loadCheckoutProps(orgId);
  // The Health look (globals.css) keys on this marker inside data-mode="healthy"; the cookie wins on /checkout.
  const health = formKind(resolveMode((await headers()).get("host"), await cookies(), null, "/checkout")) === "health";
  return { props, health };
}
