import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PuzzleIcon } from "lucide-react";
import { PageHeader } from "@/components/ds";


export const Route = createFileRoute("/dashboard/settings/integrations")({
  component: function Frame() {
    return (
      <div className="grid gap-6">
        <PageHeader
          icon={PuzzleIcon}
          title="Plugin marketplace"
          subtitle="Add payments, marketing and delivery tools. Install a plugin, then open it to set it up."
        />
        <div className="min-w-0"><Outlet /></div>
      </div>
    );
  },
});
