import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageShell } from "@/components/ds";

// The Next settings layout's frame. Its permission check is each page loader's first line here: a layout is not a guard.
export const Route = createFileRoute("/dashboard/settings")({
  component: () => (
    <PageShell>
      <Outlet />
    </PageShell>
  ),
});
