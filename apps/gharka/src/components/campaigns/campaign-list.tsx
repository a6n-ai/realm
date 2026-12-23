import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Badge } from "@foundry/ui/admin/badge";
import type { CampaignSummary } from "@relay/sdk";
import { MegaphoneIcon } from "lucide-react";
import type { ReactNode } from "react";
import { filterRows, usePaged } from "../page/paging";

export type CampaignQuery = { q?: string | undefined; status?: string | undefined; audience?: string | undefined };

const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });
const LIVE = new Set(["sending", "sent"]);
const label = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Relay's campaigns, newest first. Relay has already applied the search and status; the audience filter and the pages are here. */
export function CampaignList({ rows, more, query, action }: { rows: CampaignSummary[]; more: boolean; query: CampaignQuery; action: ReactNode }) {
  // Without `q`: Relay searched already, and it may match more than the name.
  const paged = usePaged(filterRows(rows, { ...query, q: "" }, () => [], { audience: (c, v) => c.audienceKind === v }));

  return (
    <>
      <Panel>
        <ResourceTable
          label="Campaigns"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(c) => c.id}
          rowLabel={(c) => c.name}
          rowHref={(c) => ({ to: `/app/staff/campaigns/${c.id}` })}
          empty={
            query.q || query.status || query.audience ? "No campaign matches that search." : <EmptyState icon={MegaphoneIcon} title="No campaigns yet" description="Write an offer or news and send it to your customers." action={action} />
          }
          columns={[
            { header: "Name", kind: "name", cell: (c) => c.name },
            { header: "Status", cell: (c) => <Badge variant={LIVE.has(c.status) ? "default" : "secondary"}>{label(c.status)}</Badge> },
            { header: "Recipients", numeric: true, secondary: true, cell: (c) => (c.recipients > 0 ? c.recipients.toLocaleString("en-GB") : "—") },
            { header: "Updated", kind: "time", cell: (c) => when.format(c.updatedAt) },
          ]}
        />
      </Panel>
      {more ? <p className="px-4 pb-4 text-sm text-muted-foreground">{`Showing the newest ${rows.length} campaigns. Search to find older ones.`}</p> : null}
      <Pager page={paged.page} pages={paged.pages} />
    </>
  );
}
