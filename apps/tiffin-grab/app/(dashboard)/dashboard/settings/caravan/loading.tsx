import { TruckIcon } from "lucide-react";
import { SectionCard } from "@/components/ds";
import { FieldsSkeleton, SettingsPageFrame } from "../_skeletons";

export default function Loading() {
  return (
    <SettingsPageFrame icon={TruckIcon} title="Caravan" subtitle="Route planning and drivers for each day's deliveries.">
      <SectionCard title="Connection">
        <FieldsSkeleton fields={1} />
      </SectionCard>
    </SettingsPageFrame>
  );
}
