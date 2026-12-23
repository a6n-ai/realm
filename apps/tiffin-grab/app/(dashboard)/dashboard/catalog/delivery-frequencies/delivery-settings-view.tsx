import type { ComponentProps } from "react";
import { TruckIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { GroupedResourceTabs } from "../grouped-resource-tabs";

export function DeliverySettingsView({ tabs }: ComponentProps<typeof GroupedResourceTabs>) {
  return (
    <PageShell>
      <PageHeader icon={TruckIcon} title="Delivery settings" />
      <SectionCard title="Entries">
        <GroupedResourceTabs tabs={tabs} />
      </SectionCard>
    </PageShell>
  );
}
