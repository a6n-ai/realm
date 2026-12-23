import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/delivery/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/delivery/charges", statusCode: 307 });
  },
});
