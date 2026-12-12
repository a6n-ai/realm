import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import type { CampaignSummary } from "@relay/sdk";
import { MegaphoneIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { campaignsFn } from "../../lib/campaigns/campaigns.fns";

type Page = { rows: CampaignSummary[]; nextCursor: string | null };
export type CampaignQuery = { q?: string | undefined; status?: string | undefined };

const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });
const LIVE = new Set(["sending", "sent"]);
const label = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Relay's campaigns, newest first. The first page arrives with the route; search and status are the URL's, so a change reloads from page one. */
export function CampaignList({ initial, query, action }: { initial: Page; query: CampaignQuery; action: ReactNode }) {
  const [more, setMore] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const rows = [...initial.rows, ...(more?.rows ?? [])];
  const cursor = more ? more.nextCursor : initial.nextCursor;

  const loadMore = async () => {
    if (!cursor || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const next = await campaignsFn({ data: { ...query, cursor } });
      if (!next?.setUp) throw new Error("not set up");
      setMore({ rows: [...(more?.rows ?? []), ...next.rows], nextCursor: next.nextCursor });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Panel>
        <ResourceTable
          label="Campaigns"
          rows={rows}
          rowKey={(c) => c.id}
          rowLabel={(c) => c.name}
          rowHref={(c) => ({ to: `/app/staff/campaigns/${c.id}` })}
          empty={
            query.q || query.status ? "No campaign matches that." : <EmptyState icon={MegaphoneIcon} title="No campaigns yet" description="Write an offer or news and send it to your customers." action={action} />
          }
          columns={[
            { header: "Name", kind: "name", cell: (c) => c.name },
            { header: "Status", cell: (c) => <Badge variant={LIVE.has(c.status) ? "default" : "secondary"}>{label(c.status)}</Badge> },
            { header: "Recipients", numeric: true, secondary: true, cell: (c) => (c.recipients > 0 ? c.recipients.toLocaleString("en-GB") : "—") },
            { header: "Updated", kind: "time", cell: (c) => when.format(c.updatedAt) },
          ]}
        />
      </Panel>
      <div className="grid justify-items-center gap-2 px-4 pb-8">
        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load more campaigns. Try again.
          </p>
        ) : null}
        {cursor ? (
          <Button variant="outline" disabled={busy} onClick={() => void loadMore()}>
            {busy ? "Loading…" : "Load more"}
          </Button>
        ) : null}
      </div>
    </>
  );
}
