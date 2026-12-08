import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/settings/payments/add/loading";
import { PaymentsBackLink } from "@/app/(dashboard)/dashboard/settings/payments/back-link";
import { ProviderCatalog } from "@/app/(dashboard)/dashboard/settings/payments/provider-catalog";
import { loadProviderCatalog } from "../../../../lib/settings-secrets.fns";

export const Route = createFileRoute("/dashboard/settings/payments/add")({
  loader: () => loadProviderCatalog(),
  pendingComponent: Loading,
  component: function AddPaymentProvider() {
    const { installedIds, blockedPluginIds } = Route.useLoaderData();
    return (
      <div className="flex flex-col gap-4">
        <PaymentsBackLink />
        <h2 className="text-base font-semibold tracking-tight">Add a payment method</h2>
        <ProviderCatalog installedIds={installedIds} blockedPluginIds={blockedPluginIds} />
      </div>
    );
  },
});
