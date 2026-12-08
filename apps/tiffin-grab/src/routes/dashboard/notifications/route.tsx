import { createFileRoute, Outlet } from "@tanstack/react-router";
import { BellIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import { DatedTabNav } from "@/components/filters/dated-tab-nav";

export const Route = createFileRoute("/dashboard/notifications")({
  component: function NotificationsLayout() {
    return (
      <PageShell>
        <div data-editor-hidden className="space-y-6">
          <PageHeader
            icon={BellIcon}
            title="Notifications"
            subtitle="Templates, delivery logs, and analytics."
          />
          <DatedTabNav
            ariaLabel="Notifications sections"
            tabs={[
              { href: "/dashboard/notifications/templates", label: "Templates" },
              { href: "/dashboard/notifications/campaigns", label: "Campaigns" },
              { href: "/dashboard/notifications/contact-lists", label: "Contact lists" },
              { href: "/dashboard/notifications/unsubscribed", label: "Unsubscribed" },
              { href: "/dashboard/notifications/logs", label: "Logs" },
              { href: "/dashboard/notifications/analytics", label: "Analytics" },
            ]}
          />
        </div>
        <div className="min-w-0">
            <Outlet />
          </div>
      </PageShell>
    );
  },
});
