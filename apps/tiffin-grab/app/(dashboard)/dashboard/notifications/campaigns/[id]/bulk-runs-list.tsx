import { formatDateOnly, formatEpoch } from "@/lib/format/datetime";
import type { CampaignRun } from "@/lib/notifications/campaigns.page-data.d1";

export function BulkRunsList({ runs: rows, timeZone }: { runs: CampaignRun[]; timeZone: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Not sent yet.</p>;

  return (
    <div className="divide-y text-sm">
      <div className="grid grid-cols-[1fr_repeat(4,4.5rem)] gap-2 pb-2 text-xs text-muted-foreground">
        <span>Run</span>
        <span className="text-right">Recipients</span>
        <span className="text-right">Sent</span>
        <span className="text-right">Opened</span>
        <span className="text-right">Failed</span>
      </div>
      {rows.map((r) => (
        <div key={`${r.kind}:${r.key}`} className="grid grid-cols-[1fr_repeat(4,4.5rem)] items-center gap-2 py-2 tabular-nums">
          <div className="min-w-0">
            <p className="font-medium">
              {r.kind === "week" ? `Week of ${formatDateOnly(r.key, { mode: "long" })}` : "Single customer"}
            </p>
            <p className="text-xs text-muted-foreground">{formatEpoch(r.started, { mode: "datetime", timeZone })}</p>
          </div>
          <span className="text-right">{r.recipients}</span>
          <span className="text-right">{r.sent}</span>
          <span className="text-right text-ok">{r.opened}</span>
          <span className={r.failed > 0 ? "text-right text-bad" : "text-right text-muted-foreground"}>{r.failed}</span>
        </div>
      ))}
    </div>
  );
}
