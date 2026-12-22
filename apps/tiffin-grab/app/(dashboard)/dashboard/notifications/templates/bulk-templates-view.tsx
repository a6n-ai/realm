import Link from "@/lib/web/link";
import { ChevronRightIcon } from "lucide-react";
import { Badge } from "@foundry/ui/badge";
import { NoAccessNote } from "@/components/auth/no-access-note";
import { SectionCard } from "@/components/ds";
import { formatEpoch } from "@/lib/format/datetime";
import type { bulkTemplatesPageData } from "@/lib/notifications/templates.page-data.d1";

/**
 * Bulk templates: reusable sends to existing customers (weekly menu reminder).
 * Backed by a system campaign, so each keeps results, unsubscribes, logs and
 * its run history on the campaign page this links to.
 */
export function BulkTemplatesView({ data }: { data: Awaited<ReturnType<typeof bulkTemplatesPageData>> }) {
  if (!data) return <NoAccessNote />;
  return (
    <SectionCard
      title="Bulk templates"
      subtitle="Sent to many customers at once from the transactional address. Open one for its runs, results, unsubscribes and logs."
    >
      <div className="divide-y">
        {data.rows.map((r) => {
          return (
            <Link
              key={r.publicId}
              href={`/dashboard/notifications/campaigns/${r.publicId}`}
              className="flex items-center justify-between gap-3 py-3 hover:bg-muted/40"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-medium">
                  {r.name} <Badge variant="outline">Bulk</Badge>
                </p>
                <p className="text-sm text-muted-foreground">
                  {r.sentAt ? `Last run ${formatEpoch(r.sentAt, { mode: "datetime", timeZone: data.timeZone })}` : "Not sent yet"}
                  {" · "}
                  {r.counts.queued ?? 0} queued · {r.counts.delivered ?? 0} delivered · {r.counts.opened ?? 0} opens
                </p>
              </div>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          );
        })}
      </div>
    </SectionCard>
  );
}
