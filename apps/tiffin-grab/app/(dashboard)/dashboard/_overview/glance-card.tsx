import { ActivityIcon, PackageIcon, RefreshCwIcon, UtensilsCrossedIcon } from "lucide-react";
import { StatCards, type StatCardItem } from "@/components/dashboard/stat-cards";
import type { OverviewData } from "@/lib/overview/overview-core";

/** The four headline figures in one divided card. No revenue on the Overview; it lives in Analytics. */
export function GlanceCardView({ data: s }: { data: Awaited<ReturnType<OverviewData["glanceData"]>> }) {
  const rate = s.renewalRate;
  const items: StatCardItem[] = [
    {
      label: "Tiffins today",
      icon: UtensilsCrossedIcon,
      value: s.tiffinsToday,
      hint: "Scheduled for delivery today",
      delta: { now: s.tiffinsToday, before: s.tiffinsLastWeek, good: "up" },
      compareLabel: "same day last week",
    },
    {
      label: "Orders this week",
      icon: PackageIcon,
      value: s.orders7,
      hint: "Placed in the last 7 days",
      delta: { now: s.orders7, before: s.ordersPrev7, good: "up" },
      compareLabel: "previous 7 days",
      href: s.ordersHref,
    },
    {
      label: "Active plans",
      icon: ActivityIcon,
      value: s.activePlans,
      hint: "Plans running now",
      href: s.activeHref,
    },
    {
      label: "Renewal rate 30d",
      icon: RefreshCwIcon,
      value: rate == null ? "—" : `${rate}%`,
      hint: "Ended plans that renewed, last 30 days",
      delta: rate != null && s.renewalPrevRate != null ? { now: rate, before: s.renewalPrevRate, good: "up" } : undefined,
      compareLabel: "the 30 days before",
      href: "/dashboard/renewals",
    },
  ];
  return <StatCards items={items} cols={4} />;
}
