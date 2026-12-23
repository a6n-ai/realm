import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/wallet/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/wallet/ledger", statusCode: 307 });
  },
});
