import { redirect } from "next/navigation";
import { CheckoutPageView } from "@/components/checkout/checkout-page-view";
import { customerFunnelUserId } from "@/lib/account/funnel-entry";
import { loadCheckoutProps } from "@/lib/checkout/load-props";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  // No guest checkout: every order needs a signed-in owner (payment proof upload on
  // /activate is owner-only). The /subscribe email step signs everyone in.
  if ((await customerFunnelUserId()) == null) redirect("/subscribe");
  return <CheckoutPageView props={await loadCheckoutProps(await resolveRequestOrg())} />;
}
