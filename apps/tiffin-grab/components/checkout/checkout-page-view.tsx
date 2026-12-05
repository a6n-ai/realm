import { Checkout } from "@/components/checkout/checkout";
import { CheckoutUnavailable } from "@/components/checkout/checkout-unavailable";
import type { CheckoutProps } from "@/lib/checkout/load-props";

export function CheckoutPageView({ props }: { props: CheckoutProps | null }) {
  if (!props) return <CheckoutUnavailable />;
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-4 sm:pb-10">
      <Checkout {...props} closeHref="/me" />
    </main>
  );
}
