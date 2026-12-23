import { createFileRoute, redirect } from "@tanstack/react-router";

// Saved links to the old Support hours page land on Support, where the hours now live.
export const Route = createFileRoute("/app/staff/settings/support-hours")({
  beforeLoad: () => {
    throw redirect({ to: "/app/staff/settings/support" });
  },
});
