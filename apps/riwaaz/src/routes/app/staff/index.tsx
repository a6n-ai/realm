import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/app/staff/")({
  beforeLoad: () => {
    throw redirect({ to: "/app/staff/enquiries" });
  },
});
