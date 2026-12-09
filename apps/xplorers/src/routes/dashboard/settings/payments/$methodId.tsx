import { createFileRoute } from "@tanstack/react-router";
import { PaymentsForm, PaymentsFormSkeleton } from "@/app/(dashboard)/dashboard/settings/payments/payments-form";
import { loadPaymentMethod } from "../../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/payments/$methodId")({
  loader: ({ params }) => loadPaymentMethod({ data: params.methodId }),
  pendingComponent: PaymentsFormSkeleton,
  component: function PaymentMethodPage() {
    const { config, activeMethodId } = Route.useLoaderData();
    return <PaymentsForm key={activeMethodId} initial={config} activeMethodId={activeMethodId} />;
  },
});
