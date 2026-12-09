import { createFileRoute, Outlet } from "@tanstack/react-router";
import { checkStaffGate } from "../../lib/dashboard-layout.fns";

// The shell comes with the dashboard port; until then the layout is only the gate.
export const Route = createFileRoute("/dashboard")({
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkStaffGate();
  },
  component: Outlet,
});
