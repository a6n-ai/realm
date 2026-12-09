import { SettingsIcon } from "lucide-react";
import { PageHeader, SectionCard } from "@foundry/design-system";
import { SettingsForm } from "./settings-form";

export function GeneralView({ timezone, currency }: { timezone: string; currency: string }) {
  return (
    <div className="grid gap-6">
      <PageHeader icon={SettingsIcon} title="General" subtitle="Timezone and currency for the whole studio." />
      <SectionCard title="Time & money">
        <SettingsForm timezone={timezone} currency={currency} />
      </SectionCard>
    </div>
  );
}
