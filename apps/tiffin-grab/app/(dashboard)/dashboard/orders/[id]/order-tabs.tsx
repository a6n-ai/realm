"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "@/lib/web/navigation";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";

export const ORDER_TABS = ["overview", "deliveries", "payments", "activity"] as const;
export type OrderTab = (typeof ORDER_TABS)[number];

const LABEL: Record<OrderTab, string> = {
  overview: "Overview",
  deliveries: "Deliveries",
  payments: "Payments",
  activity: "Activity",
};

/** `?tab=` keeps the open tab across refreshes and shareable links; the loader does not depend on it. */
export function OrderTabs({
  panels,
  counts,
  hidden = [],
}: {
  panels: Record<OrderTab, ReactNode>;
  counts?: Partial<Record<OrderTab, number>>;
  /** Tabs the viewer can't open (their permission is missing); they are not rendered. */
  hidden?: readonly OrderTab[];
}) {
  const tabs = ORDER_TABS.filter((t) => !hidden.includes(t));
  const raw = useSearchParams().get("tab");
  const value: OrderTab = (tabs as readonly string[]).includes(raw ?? "") ? (raw as OrderTab) : "overview";

  return (
    <div className="min-w-0">
      {/* The activity log's page and size belong to its own table, not the other tabs. */}
      <SearchTabs param="tab" reset={["page", "size"]} replace tabs={tabs.map((t) => ({ value: t, label: LABEL[t], count: counts?.[t] }))} />
      <section aria-label={LABEL[value]} className="space-y-4">{panels[value]}</section>
    </div>
  );
}
