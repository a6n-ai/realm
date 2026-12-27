import { createFileRoute, redirect } from "@tanstack/react-router";

// Each way to pay is its own card in the plugin marketplace now.
export const Route = createFileRoute("/dashboard/settings/payments/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/settings/integrations", statusCode: 307 });
  },
});
