"use client";

import Link from "@/lib/web/link";
import { usePathname, useSearchParams } from "@/lib/web/navigation";
import { Badge } from "@/components/reui/badge";
import { Tabs, TabsList, TabsTrigger } from "@foundry/ui/tabs";
import type { QueueTab } from "@/lib/inquiries/inquiries.service.d1";

const TABS: { value: QueueTab; label: string }[] = [
  { value: "due", label: "Due today" },
  { value: "overdue", label: "Overdue" },
  { value: "upcoming", label: "Upcoming" },
  { value: "open", label: "All open" },
  { value: "closed", label: "Closed" },
  { value: "quick", label: "Quick adds" },
];

/** Switching tabs keeps the other filters and resets the page. */
export function QueueTabs({ counts }: { counts?: Record<QueueTab, number> }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const drilled = sp.has("bucket");
  const current = TABS.find((t) => t.value === sp.get("queue"))?.value ?? "due";
  const href = (tab: QueueTab) => {
    const next = new URLSearchParams(sp.toString());
    next.set("queue", tab);
    next.delete("bucket");
    next.delete("page");
    return `${pathname}?${next.toString()}`;
  };
  return (
    <Tabs value={drilled ? "" : current} activation="manual">
      <TabsList variant="line" aria-label="Follow-up queues">
        {TABS.map((t) => (
          <TabsTrigger key={t.value} value={t.value} className="gap-1.5" render={<Link href={href(t.value)} prefetch={false} />}>
            {t.label}
            {counts && (
              <Badge variant={t.value === "overdue" && counts.overdue > 0 ? "destructive-light" : "secondary"} className="tabular-nums">
                {counts[t.value]}
              </Badge>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
