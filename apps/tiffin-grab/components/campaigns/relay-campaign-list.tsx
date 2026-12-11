"use client";

import { useState } from "react";
import { MegaphoneIcon, PlusIcon } from "lucide-react";
import { DataTable, type Column } from "@foundry/design-system";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { TableCell } from "@foundry/ui/table";
import { AppDate } from "@/components/dashboard/app-date";
import { ReuiFacetFilters } from "@/components/filters/reui-facet-filters";
import { RELAY_CAMPAIGNS_SPEC } from "@/lib/relay/campaign-list";
import type { RelayCampaignRow } from "@/lib/relay/client";
import { relayPath } from "@/lib/relay/embed-paths";
import { siteOfBrand } from "@/lib/relay/embed-flag";
import Link from "@/lib/web/link";
import { loadRelayCampaigns, type Brand } from "@/src/lib/relay-embed.fns";

type Page = { rows: RelayCampaignRow[]; nextCursor: string | null };
type Query = { q?: string | undefined; status?: string | undefined };

const COLUMNS: readonly Column<"name" | "status" | "recipients" | "updatedAt">[] = [
  { key: "name", label: "Name" },
  { key: "status", label: "Status" },
  { key: "recipients", label: "Recipients", align: "right" },
  { key: "updatedAt", label: "Updated", align: "right" },
];

const LIVE = new Set(["sending", "sent"]);

/**
 * Relay's campaigns in TiffinGrab's own table, search and status pills. The first page arrives with the route;
 * search and status are the URL's `q` and `status`, so a change reloads the route and starts over from page one.
 */
export function RelayCampaignList({ brand, initial, query }: { brand: Brand; initial: Page; query: Query }) {
  const [more, setMore] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const rows = [...initial.rows, ...(more?.rows ?? [])];
  const cursor = more ? more.nextCursor : initial.nextCursor;
  const create = (
    <Button size="sm" render={<Link href={relayPath(brand, { kind: "form" })} />}>
      <PlusIcon /> New campaign
    </Button>
  );

  const loadMore = async () => {
    if (!cursor || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const next = await loadRelayCampaigns({ data: { site: siteOfBrand(brand), ...query, cursor } });
      setMore({ rows: [...(more?.rows ?? []), ...next.rows], nextCursor: next.nextCursor });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <DataTable
        columns={COLUMNS}
        rows={rows}
        rowKey={(r) => r.id}
        search={{ placeholder: "Search campaigns…", shortPlaceholder: "Search…", debounceMs: 300 }}
        filters={<ReuiFacetFilters spec={RELAY_CAMPAIGNS_SPEC} />}
        actions={create}
        emptyIcon={MegaphoneIcon}
        emptyMessage="No campaigns yet."
        emptySearchMessage="No campaigns match your search."
        emptyAction={create}
        renderRow={(r) => (
          <>
            <TableCell className="font-medium">
              <Link href={relayPath(brand, { kind: "view", id: r.id })} className="underline-offset-4 hover:underline">
                {r.name}
              </Link>
            </TableCell>
            <TableCell>
              <Badge variant={LIVE.has(r.status) ? "secondary" : "outline"}>{r.status[0]!.toUpperCase() + r.status.slice(1)}</Badge>
            </TableCell>
            <TableCell numeric className="text-right tabular-nums text-muted-foreground">
              {r.recipients > 0 ? r.recipients.toLocaleString() : "—"}
            </TableCell>
            <TableCell numeric className="text-right tabular-nums text-muted-foreground">
              <AppDate value={r.updatedAt} />
            </TableCell>
          </>
        )}
      />
      {failed ? (
        <p role="alert" className="text-center text-sm text-destructive">
          Could not load more campaigns. Try again.
        </p>
      ) : null}
      {cursor ? (
        <div className="flex justify-center">
          <Button variant="outline" disabled={busy} onClick={() => void loadMore()}>
            {busy ? "Loading…" : "Load more"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
