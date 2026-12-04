import type { ReactNode } from "react";
import { Building2Icon } from "lucide-react";
import { PageHeader, PageShell, RoutedTabNav } from "@/components/ds";

export function OrganizationFrame({ canReadRoles, children }: { canReadRoles: boolean; children: ReactNode }) {
  return (
    <PageShell>
      <PageHeader icon={Building2Icon} title="Organization" subtitle="Your brand, its franchises and the staff who run them." />
      {/* "Clients" keeps its /settings URL so existing links and bookmarks still land. */}
      <RoutedTabNav
        ariaLabel="Organization sections"
        tabs={[
          { href: "/dashboard/organization/overview", label: "Overview" },
          { href: "/dashboard/organization/people", label: "People" },
          ...(canReadRoles ? [{ href: "/dashboard/organization/roles", label: "Roles" }] : []),
          { href: "/dashboard/organization/settings", label: "Clients" },
        ]}
      />
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
    </PageShell>
  );
}
