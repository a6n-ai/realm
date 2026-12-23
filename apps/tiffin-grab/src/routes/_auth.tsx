import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AuthLayoutView } from "@/components/auth/auth-layout-view";

export const Route = createFileRoute("/_auth")({
  component: () => (
    <AuthLayoutView>
      <Outlet />
    </AuthLayoutView>
  ),
});
