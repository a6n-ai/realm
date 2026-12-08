import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageShell } from "@/components/ds";

// A layout is not a guard: each page loader checks permission first.
export const Route = createFileRoute("/dashboard/settings")({
  component: () => (
    <PageShell>
      <Outlet />
    </PageShell>
  ),
});
