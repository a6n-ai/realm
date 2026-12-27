import { createFileRoute } from "@tanstack/react-router";
import { TagIcon } from "lucide-react";
import { PageHeader } from "@foundry/design-system";
import { PageLoading } from "@foundry/navigation/page-loading";
import { PricingView } from "@/app/(dashboard)/dashboard/settings/pricing/pricing-view";
import { loadSettingsPricing } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings/pricing")({
  loader: () => loadSettingsPricing(),
  pendingComponent: () => <PageLoading header={<PageHeader icon={TagIcon} title="Pricing" subtitle="Default per-child prices that classes inherit unless they override them." />} layout="form" />,
  component: function PricingSettingsPage() {
    return <PricingView {...Route.useLoaderData()} />;
  },
});
