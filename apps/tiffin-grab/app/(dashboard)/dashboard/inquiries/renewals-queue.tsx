import Link from "next/link";
import { Badge } from "@/components/reui/badge";
import { Skeleton } from "@foundry/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@foundry/ui/tabs";
import type { FacetDef } from "@/components/ds";
import type { renewalQueueData } from "@/lib/inquiries/inquiries-list.page-data";
import { ALL_OWNERS, ME } from "@/lib/list/presets";
import type { RenewalQueue } from "@/lib/renewals/filters";
import { RenewalsQueueList, RenewalsQueueListSkeleton } from "./renewals-queue-list";

const TABS: { value: RenewalQueue; label: string }[] = [
  { value: "renew", label: "To renew" },
  { value: "due", label: "Due today" },
  { value: "overdue", label: "Overdue" },
  { value: "upcoming", label: "Upcoming" },
  { value: "open", label: "All open" },
  { value: "closed", label: "Closed" },
];
/** Switching queues keeps the owner, range and search, and resets the page. */
function queueHref(sp: Record<string, string | undefined>, queue: RenewalQueue): string {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string" && !["page", "queue", "bucket", "highlight"].includes(k)) next.set(k, v);
  }
  next.set("view", "renewals");
  next.set("queue", queue);
  return `/dashboard/inquiries?${next.toString()}`;
}
/** The Renewals view of the follow-up queue. */
export function RenewalsQueueView({ data, search }: { data: NonNullable<Awaited<ReturnType<typeof renewalQueueData>>>; search: Record<string, string | undefined> }) {
  const { queue, counts, owners, rows, total, page, size, today } = data;
  const spec: FacetDef[] = [
    { kind: "select", field: "owner", label: "Owner", options: [{ value: ME, label: "Me" }, { value: ALL_OWNERS, label: "All owners" }, ...owners] },
    { kind: "search", fields: ["fullName", "deploymentId", "phone"] },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Tabs value={queue}>
        <TabsList variant="line" aria-label="Renewal follow-up queues">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="gap-1.5" render={<Link href={queueHref(search, t.value)} prefetch={false} />}>
              {t.label}
              <Badge variant={t.value === "overdue" && counts.overdue > 0 ? "destructive-light" : "secondary"} className="tabular-nums">
                {counts[t.value]}
              </Badge>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <RenewalsQueueList rows={rows} total={total} page={page} size={size} queue={queue} today={today} spec={spec} />
    </div>
  );
}

/** Queue tabs, then table rows: the shape of the Renewals view while it loads. */
export function RenewalsQueueSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-24" />
        ))}
      </div>
      <RenewalsQueueListSkeleton />
    </div>
  );
}
