import { createFileRoute, Outlet } from "@tanstack/react-router";
import { UserIcon } from "lucide-react";
import { AccountNav } from "@/app/(dashboard)/dashboard/account/account-nav";
import { PageHeader, PageShell } from "@/components/ds";
import { loadAccountShell } from "../../../lib/account.fns";

export const Route = createFileRoute("/dashboard/account")({
  loader: () => loadAccountShell(),
  component: function Account() {
    const { role } = Route.useLoaderData();
    return (
      <PageShell>
        <PageHeader icon={UserIcon} title="Account" subtitle="Manage your profile, contact details, and security settings." />
        <div className="grid gap-6 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-10">
          <AccountNav role={role} />
          <div className="min-w-0 max-w-2xl">
            <Outlet />
          </div>
        </div>
      </PageShell>
    );
  },
});
