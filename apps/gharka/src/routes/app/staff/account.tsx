import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/app/staff/account")({
  beforeLoad: () => {
    throw redirect({ to: "/app/staff/settings/account" });
  },
});
