import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/settings/payments/[methodId]/loading";
import { PaymentsForm } from "@/app/(dashboard)/dashboard/settings/payments/payments-form";
import { loadPaymentMethod } from "../../../../lib/settings-secrets.fns";

export const Route = createFileRoute("/dashboard/settings/payments/$methodId")({
  preload: false,
  loader: ({ params }) => loadPaymentMethod({ data: params.methodId }),
  pendingComponent: Loading,
  component: function PaymentMethod() {
    const { cfg, methodId } = Route.useLoaderData();
    return (
      <div className="space-y-4">
        <PaymentsForm key={methodId} initial={cfg} activeMethodId={methodId} />
      </div>
    );
  },
});
