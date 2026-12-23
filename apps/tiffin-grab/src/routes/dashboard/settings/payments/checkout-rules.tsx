import { createFileRoute } from "@tanstack/react-router";
import { PaymentsBackLink } from "@/app/(dashboard)/dashboard/settings/payments/back-link";
import Loading from "@/app/(dashboard)/dashboard/settings/payments/checkout-rules/loading";
import { ProvinceTaxForm } from "@/app/(dashboard)/dashboard/settings/payments/checkout-rules/province-tax-form";
import { loadCheckoutRules } from "../../../../lib/settings-secrets.fns";

export const Route = createFileRoute("/dashboard/settings/payments/checkout-rules")({
  loader: () => loadCheckoutRules(),
  pendingComponent: Loading,
  component: function CheckoutRules() {
    return (
      <div className="grid gap-6">
        <PaymentsBackLink />
        <ProvinceTaxForm overrides={Route.useLoaderData()} />
      </div>
    );
  },
});
