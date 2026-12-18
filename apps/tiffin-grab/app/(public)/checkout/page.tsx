import { CheckoutPageView } from "@/components/checkout/checkout-page-view";
import { checkoutPageData } from "@/lib/wire/funnel-pages.d1";

export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  return <CheckoutPageView {...await checkoutPageData()} />;
}
