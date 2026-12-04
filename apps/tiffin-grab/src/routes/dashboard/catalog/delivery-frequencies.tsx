import { createFileRoute } from "@tanstack/react-router";
import { ResourceEditorSkeleton } from "@/app/(dashboard)/dashboard/catalog/[resource]/resource-editor";
import { CatalogList } from "@/app/(dashboard)/dashboard/catalog/catalog-list";
import { DeliverySettingsView } from "@/app/(dashboard)/dashboard/catalog/delivery-frequencies/delivery-settings-view";
import { TiffinsPerWeekForm } from "@/app/(dashboard)/dashboard/catalog/delivery-frequencies/tiffins-per-week-form";
import { DeliveryChargesBoundary } from "@/app/(dashboard)/dashboard/delivery/charges/delivery-clients";
import { loadDeliverySettings } from "../../../lib/catalog.fns";

const tabs = [
  ["delivery-frequencies", "Frequencies"],
  ["duration-packages", "Duration packages"],
  ["tiffins-per-week", "Tiffins per week"],
  ["delivery-charges", "Delivery charges"],
] as const;

export const Route = createFileRoute("/dashboard/catalog/delivery-frequencies")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadDeliverySettings({ data: deps.query }),
  pendingComponent: () => <DeliverySettingsView tabs={tabs.map(([value, label], i) => ({ value, label, content: i ? null : <ResourceEditorSkeleton resource="delivery-frequencies" /> }))} />,
  component: function DeliverySettingsPage() {
    const { frequencies, durations, tiffins, charges } = Route.useLoaderData();
    const content = [
      <CatalogList key="f" {...frequencies} />,
      <CatalogList key="d" {...durations} />,
      <TiffinsPerWeekForm key="t" {...tiffins} />,
      <DeliveryChargesBoundary key="c" initialBaseCharge={charges.baseCharge} initialDeliveryStrategies={charges.deliveryStrategies} initialStrategyGroups={charges.strategyGroups} />,
    ];
    return <DeliverySettingsView tabs={tabs.map(([value, label], i) => ({ value, label, content: content[i] }))} />;
  },
});
