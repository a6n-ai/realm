import { createFileRoute, redirect } from "@tanstack/react-router";

// next.config.ts redirects /dashboard/wallet to the ledger.
export const Route = createFileRoute("/dashboard/wallet/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/wallet/ledger", statusCode: 307 });
  },
});
