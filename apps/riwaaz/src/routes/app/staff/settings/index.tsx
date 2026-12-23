import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/app/staff/settings/")({
  beforeLoad: () => {
    throw redirect({ to: "/app/staff/settings/lead-sources" });
  },
});
