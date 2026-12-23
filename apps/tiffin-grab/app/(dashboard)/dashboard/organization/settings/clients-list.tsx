"use client";

import type { ClientListRow } from "@/lib/services/organization.page-data.d1";
import { useMemo } from "react";
import Link from "@/lib/web/link";
import { usePathname, useSearchParams } from "@/lib/web/navigation";
import { Building2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { TableCell } from "@foundry/ui/table";
import { Badge } from "@/components/reui/badge";
import { DataTable, RowActions, UserAvatar, useListNav, type Column } from "@/components/ds";
import type { SortState } from "@foundry/design-system/list-sort";
import { CreateClientButton } from "./create-client-button";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";

const ALL = "all";


const COLUMNS: readonly Column<"name" | "clientCode" | "memberCount" | "actions">[] = [
  { key: "name", label: "Name", sortable: true },
  { key: "clientCode", label: "Client code", sortable: true },
  { key: "memberCount", label: "Members", sortable: true, align: "right" },
  { key: "actions", label: "" },
];

export function ClientsList({
  rows,
  sort,
}: {
  rows: ClientListRow[];
  sort: SortState<"name" | "clientCode" | "memberCount">;
}) {
  const nav = useListNav();
  const pathname = usePathname();
  const params = useSearchParams();
  const staffFilter = params.get("staff") === "none" ? "none" : ALL;
  const write = (value: string) => {
    const sp = new URLSearchParams(params.toString());
    if (value === ALL) sp.delete("staff");
    else sp.set("staff", value);
    const qs = sp.toString();
    nav(qs ? `${pathname}?${qs}` : pathname);
  };

  // Small dataset, so filter client-side rather than round-tripping to the server, same call as the users
  // list. The URL is the filter so a KPI card can land on the same rows.
  const filteredRows = useMemo(
    () => rows.filter((r) => staffFilter !== "none" || r.memberCount === 0),
    [rows, staffFilter],
  );

  return (
    <DataTable
      pagination="client"
      columns={COLUMNS}
      rows={filteredRows}
      rowKey={(r) => r.id}
      sort={sort}
      idAccessor={(r) => r.id}
      idHref={(r) => `/dashboard/organization/settings/${r.id}`}
      search={{ placeholder: "Search clients…", shortPlaceholder: "Search…", keys: ["name", "clientCode"] }}
      filters={
          <Select value={staffFilter} onValueChange={write}>
            <SelectTrigger size="sm" className="w-32"><SelectValue placeholder="Staff" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any staff</SelectItem>
              <SelectItem value="none">No staff</SelectItem>
            </SelectContent>
          </Select>
      }
      emptyIcon={Building2}
      emptyMessage="No clients yet."
      emptySearchMessage="No clients match your search."
      renderRow={(r) => (
        <>
          <TableCell className="font-medium">
            <Link href={`/dashboard/organization/settings/${r.id}`} className="flex items-center gap-3 hover:underline">
              <UserAvatar name={r.name} size="sm" />
              {r.name}
              {r.isDefault && <Badge variant="primary-light">Default</Badge>}
            </Link>
          </TableCell>
          <TableCell mono className="font-mono text-sm">{r.clientCode}</TableCell>
          <TableCell numeric className="text-right tabular-nums">{r.memberCount}</TableCell>
          <TableCell>
            {r.isDefault && (
              <RowActions>
                <CreateClientButton />
              </RowActions>
            )}
          </TableCell>
        </>
      )}
    />
  );
}

export function ClientsListSkeleton() {
  return <TableRowsSkeleton columns={COLUMNS} hasId search="Search clients…" />;
}
