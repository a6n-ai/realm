import { createFileRoute } from "@tanstack/react-router";
import { PaymentsBackLink } from "@/app/(dashboard)/dashboard/settings/payments/back-link";
import Loading from "@/app/(dashboard)/dashboard/settings/payments/stripe/loading";
import { StripeSettingsForm } from "@/app/(dashboard)/dashboard/settings/payments/stripe/stripe-settings-form";
import { loadStripeSettings } from "../../../../lib/settings-secrets.fns";

export const Route = createFileRoute("/dashboard/settings/payments/stripe")({
  preload: false,
  loader: () => loadStripeSettings(),
  pendingComponent: Loading,
  component: function StripeSettings() {
    return (
      <div className="grid gap-4">
        <PaymentsBackLink />
        <StripeSettingsForm view={Route.useLoaderData()} />
      </div>
    );
  },
});
