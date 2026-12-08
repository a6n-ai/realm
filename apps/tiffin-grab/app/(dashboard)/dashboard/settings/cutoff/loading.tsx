import { AlarmClockIcon } from "lucide-react";
import { SectionCard } from "@/components/ds";
import { SettingsPageFrame } from "../_skeletons";
import { CutoffChangesSkeleton } from "./cutoff-changes-card";
import { CutoffHourSkeleton } from "./cutoff-hour-form";

export default function Loading() {
  return (
    <SettingsPageFrame icon={AlarmClockIcon} title="Cutoff">
      <SectionCard title="Cutoff hour" subtitle="When the next day's orders lock.">
        <CutoffHourSkeleton />
      </SectionCard>
      <CutoffChangesSkeleton />
    </SettingsPageFrame>
  );
}
