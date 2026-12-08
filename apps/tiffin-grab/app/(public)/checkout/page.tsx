import { CheckoutPageView } from "@/components/checkout/checkout-page-view";
import { checkoutPageData } from "@/lib/checkout/checkout.page-data";

export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  return <CheckoutPageView {...await checkoutPageData()} />;
}
