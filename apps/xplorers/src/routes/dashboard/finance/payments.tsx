import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/finance/payments")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/payments/all" });
  },
});
