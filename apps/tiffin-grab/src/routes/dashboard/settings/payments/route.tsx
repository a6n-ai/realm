import { createFileRoute, Outlet } from "@tanstack/react-router";
import { BanknoteIcon } from "lucide-react";
import { PageHeader } from "@/components/ds";


export const Route = createFileRoute("/dashboard/settings/payments")({
  component: function Frame() {
    return (
      <div className="grid gap-6">
        <PageHeader
          icon={BanknoteIcon}
          title="Payment"
          subtitle="How customers pay at checkout, and the tax rules every order follows."
        />
        <div className="min-w-0"><Outlet /></div>
      </div>
    );
  },
});
