import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/finance/ledger")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/payments/ledger" });
  },
});
