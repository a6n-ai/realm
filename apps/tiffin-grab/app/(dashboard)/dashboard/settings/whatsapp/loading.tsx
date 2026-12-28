import { MessageCircleIcon } from "lucide-react";
import { SectionCard } from "@/components/ds";
import type { Brand } from "@/lib/brand";
import { FieldsSkeleton, SettingsPageFrame } from "../_skeletons";

export const whatsAppSubtitle = (site: Brand) =>
  site === "tiffingrab" ? "The chat button on the public site, the short /wa link and customer self-service." : "The chat button on the public site and the short /wa link.";

/** HealthGrab has only the chat button. */
export default function Loading({ site }: { site: Brand }) {
  return (
    <SettingsPageFrame icon={MessageCircleIcon} title="WhatsApp" subtitle={whatsAppSubtitle(site)}>
      <SectionCard title="Chat button" subtitle="Changes show on the public site within a minute.">
        <FieldsSkeleton fields={3} />
      </SectionCard>
      {site === "tiffingrab" ? (
        <SectionCard title="Customer self-service">
          <FieldsSkeleton fields={6} />
        </SectionCard>
      ) : null}
    </SettingsPageFrame>
  );
}
