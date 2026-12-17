import { MessageCircleIcon } from "lucide-react";
import { SectionCard } from "@/components/ds";
import { FieldsSkeleton, SettingsPageFrame } from "../_skeletons";

export default function Loading() {
  return (
    <SettingsPageFrame icon={MessageCircleIcon} title="WhatsApp" subtitle="The chat button on the public site and the short /wa link.">
      <SectionCard title="Chat button" subtitle="Changes show on the public site within a minute.">
        <FieldsSkeleton fields={3} />
      </SectionCard>
    </SettingsPageFrame>
  );
}
