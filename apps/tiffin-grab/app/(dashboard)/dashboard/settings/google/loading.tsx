import { CloudIcon } from "lucide-react";
import { Skeleton } from "@foundry/ui/skeleton";
import { SectionCard } from "@/components/ds";
import { FieldsSkeleton, SettingsPageFrame } from "../_skeletons";

export default function Loading() {
  return (
    <SettingsPageFrame icon={CloudIcon} title="Google" subtitle="One Google Cloud project for the Google plugins.">
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Connection" subtitle="The service account Google features sign in with.">
          <FieldsSkeleton fields={1} />
        </SectionCard>
        <SectionCard title="Check the connection" subtitle="Asks Google for a token with the saved key.">
          <Skeleton className="h-9 w-32" />
        </SectionCard>
      </div>
      <SectionCard title="Set up in Google Cloud">
        <Skeleton className="h-32 w-full" />
      </SectionCard>
    </SettingsPageFrame>
  );
}
