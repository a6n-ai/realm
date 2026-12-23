import type { ReactNode } from "react";
import { UtensilsIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { GroupedResourceTabs } from "../grouped-resource-tabs";

export function MealSizesView({ sizes, trial }: { sizes: ReactNode; trial: ReactNode }) {
  return (
    <PageShell>
      <PageHeader icon={UtensilsIcon} title="Meal sizes" />
      <SectionCard title="Entries">
        <GroupedResourceTabs
          tabs={[
            { value: "sizes", label: "Sizes", content: sizes },
            { value: "trial", label: "Trial", content: trial },
          ]}
        />
      </SectionCard>
    </PageShell>
  );
}
