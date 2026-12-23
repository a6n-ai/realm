import type { ReactNode } from "react";
import { CrmShell } from "@foundry/crm";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import { Toaster } from "@foundry/ui/toast";
import { ModeToggle } from "@/components/mode-toggle";
import type { dashboardShellData } from "@/lib/dashboard/shell.page-data";
import { AppBottomNav } from "./app-bottom-nav";
import { AppBrand } from "./app-brand";
import { AppBreadcrumbs } from "./app-breadcrumbs";
import { AppSidebar } from "./app-sidebar";
import { OrgSwitcher } from "./org-switcher";

export function DashboardShellView({ shell, children }: { shell: Awaited<ReturnType<typeof dashboardShellData>>; children: ReactNode }) {
  return (
    <div className="crm-app admin-ui">
      <TimezoneProvider tz={shell.timezone}>
        <CrmShell
          hideSidebarOnMobile
          brand={<AppBrand href="/dashboard" />}
          sidebar={<AppSidebar user={shell.user} granted={shell.granted} />}
          breadcrumbs={<AppBreadcrumbs />}
          actions={
            <>
              <OrgSwitcher organizations={shell.organizations} activeOrganizationId={shell.activeOrganizationId} />
              <ModeToggle />
            </>
          }
          bottomNav={<AppBottomNav granted={shell.granted} />}
        >
          {children}
        </CrmShell>
        <Toaster position="top-right" />
      </TimezoneProvider>
    </div>
  );
}
