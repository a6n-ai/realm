import { createFileRoute, Outlet } from "@tanstack/react-router";

// Skeleton shell: the real dashboard layout (sidebar, access provider, header) is ported with the dashboard phase.
// Each page still checks its own permission; this layout is not a guard.
export const Route = createFileRoute("/dashboard")({
  component: () => (
    <div className="admin-ui min-h-screen p-6">
      <Outlet />
    </div>
  ),
});
