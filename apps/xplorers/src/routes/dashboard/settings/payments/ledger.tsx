import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/settings/payments/ledger")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/payments/ledger" });
  },
});
