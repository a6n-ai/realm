import { createFileRoute } from "@tanstack/react-router";
import { PricingView } from "@/app/(dashboard)/dashboard/settings/pricing/pricing-view";
import { loadSettingsPricing } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/pricing")({
  loader: () => loadSettingsPricing(),
  component: function PricingSettingsPage() {
    return <PricingView {...Route.useLoaderData()} />;
  },
});
