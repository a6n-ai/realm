import { DeniedState } from "@foundry/ui/admin/error-state";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { analyticsShellFn } from "../../../../lib/analytics/filters.fns";

export const Route = createFileRoute("/app/staff/analytics/")({
  loader: async () => {
    const shell = await analyticsShellFn({ data: {} });
    if (shell) throw redirect({ to: `/app/staff/analytics/${shell.tabs[0]}` as "/app/staff/analytics/overview", replace: true });
  },
  component: DeniedState,
});
