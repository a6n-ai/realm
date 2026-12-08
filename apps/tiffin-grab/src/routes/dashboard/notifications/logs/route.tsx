import { createFileRoute, Outlet } from "@tanstack/react-router";
import { DatedTabNav } from "@/components/filters/dated-tab-nav";
import { SectionDateRange } from "@/components/filters/section-date-range";

// A route per tab, not client Tabs: both tables use the same URL params, which would collide.
export const Route = createFileRoute("/dashboard/notifications/logs")({
  component: function LogsLayout() {
    return (
      <div className="space-y-4">
        <SectionDateRange />
        <DatedTabNav
          ariaLabel="Logs sections"
          tabs={[
            { href: "/dashboard/notifications/logs", label: "Sends" },
            { href: "/dashboard/notifications/logs/activity", label: "Activity" },
            { href: "/dashboard/notifications/logs/suppressed", label: "Suppressed" },
          ]}
        />
        <Outlet />
      </div>
    );
  },
});
