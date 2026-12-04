import { CheckCircleIcon, CircleSlashIcon, LayersIcon } from "lucide-react";
import { StatCard, StatGrid } from "@/components/ds";
import type { TemplateStatus } from "@/components/notifications/template-list";

export function TemplateStats({ items, configured }: { items: TemplateStatus[]; configured: number }) {
  return (
    <StatGrid cols={3}>
      <StatCard icon={LayersIcon} label="Events" value={items.length} hint="notification-producing events" />
      <StatCard icon={CheckCircleIcon} label="Configured" value={configured} hint="at least one channel" />
      <StatCard icon={CircleSlashIcon} label="Not configured" value={items.length - configured} hint="no template — won't send" />
    </StatGrid>
  );
}
