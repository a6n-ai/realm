"use client";

import { unwrapAction } from "@/lib/actions/unwrap";
import { useCallback, useEffect, useState } from "react";
import Link from "@/lib/web/link";
import { useRouter } from "@/lib/web/navigation";
import { MailIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Skeleton } from "@foundry/ui/skeleton";
import { TableCell } from "@foundry/ui/table";
import { DataTable } from "@/components/ds";
import { Badge } from "@/components/reui/badge";
import { relayPath } from "@/lib/relay/embed-paths";
import { UsersIcon } from "lucide-react";
import { emailAwardedMembersAction, getCoinsActionMembersAction } from "../actions";
import { showError } from "@foundry/ui/toast";
import { LoadFailed } from "@foundry/ui/load-failed";

type Status = { publicId: string; name: string | null; email: string | null; status: "awarded" | "capped" };

const COLUMNS = [
  { key: "name", label: "Customer" },
  { key: "status", label: "Result" },
] as const;

export function MemberStatuses({ actionPublicId }: { actionPublicId: string }) {
  const router = useRouter();
  const [rows, setRows] = useState<Status[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [emailing, setEmailing] = useState(false);

  const load = useCallback(async () => {
    setRows(null);
    setError(null);
    try {
      setRows((await unwrapAction(getCoinsActionMembersAction(actionPublicId))).rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the member results.");
    }
  }, [actionPublicId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function emailAwarded() {
    setEmailing(true);
    try {
      const { campaignId } = await unwrapAction(emailAwardedMembersAction(actionPublicId));
      router.push(relayPath("tiffin", { kind: "form", id: campaignId }));
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not create the campaign.");
    } finally {
      setEmailing(false);
    }
  }

  if (error)
    return <LoadFailed message={error} onRetry={() => void load()} />;
  if (!rows) return <Skeleton className="h-40 w-full" />;

  return (
    <div className="flex flex-col gap-3">
      <DataTable
        columns={COLUMNS}
        rows={rows}
        rowKey={(r) => r.publicId}
        pagination="client"
        pageSize={10}
        emptyIcon={UsersIcon}
        emptyMessage="No members were recorded for this action."
        renderRow={(r) => (
          <>
            <TableCell className="font-medium">
              <Link href={`/dashboard/customers/${r.publicId}`} className="hover:underline">{r.name ?? "Unnamed"}</Link>
            </TableCell>
            <TableCell>
              {r.status === "awarded" ? (
                <Badge variant="success-light">Awarded</Badge>
              ) : (
                <Badge variant="warning-light">Blocked by cap</Badge>
              )}
            </TableCell>
          </>
        )}
      />
      <div>
        <Button variant="outline" onClick={emailAwarded} disabled={emailing || !rows.some((r) => r.status === "awarded")}>
          <MailIcon /> {emailing ? "Creating campaign..." : "Email awarded members"}
        </Button>
      </div>
    </div>
  );
}
