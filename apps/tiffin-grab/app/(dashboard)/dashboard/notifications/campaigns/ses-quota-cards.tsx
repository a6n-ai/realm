import type { Bound } from "@/lib/runtime/bound";
import { GaugeIcon } from "lucide-react";
import { StatCard } from "@foundry/design-system";
import type { campaignSesQuota } from "@/lib/notifications/campaigns.page-data.d1";

// SES account limits, not a per-campaign figure — shown once above the list so
// an admin can see headroom before a large send.
export function SesQuotaCards({ quota }: { quota: Awaited<ReturnType<Bound<typeof campaignSesQuota>>> }) {
  if (!quota) return null;
  const remaining = Math.max(0, quota.max24HourSend - quota.sentLast24Hours);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <StatCard
        label="SES sent (24h)"
        value={`${quota.sentLast24Hours} / ${quota.max24HourSend}`}
        icon={GaugeIcon}
        hint={quota.productionAccessEnabled ? undefined : "Sandbox — verified recipients only"}
        tone={remaining === 0 ? "bad" : undefined}
      />
      <StatCard label="Remaining today" value={remaining} icon={GaugeIcon} tone={remaining === 0 ? "bad" : "ok"} />
      <StatCard label="Max send rate" value={`${quota.maxSendRate}/s`} icon={GaugeIcon} />
    </div>
  );
}
