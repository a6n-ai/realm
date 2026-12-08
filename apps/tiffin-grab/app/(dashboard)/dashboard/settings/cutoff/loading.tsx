import { AlarmClockIcon } from "lucide-react";
import { SettingsPageFrame } from "../_skeletons";
import { CutoffChangesSkeleton } from "./cutoff-changes-card";
import { CutoffNowSkeleton } from "./cutoff-now";

export default function Loading() {
  return (
    <SettingsPageFrame icon={AlarmClockIcon} title="Cutoff">
      <CutoffNowSkeleton />
      <CutoffChangesSkeleton />
    </SettingsPageFrame>
  );
}
