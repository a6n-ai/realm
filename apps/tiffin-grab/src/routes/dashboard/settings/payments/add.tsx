import { createFileRoute, redirect } from "@tanstack/react-router";

// Old address: a way to pay is added from the plugin marketplace.
export const Route = createFileRoute("/dashboard/settings/payments/add")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/settings/integrations", statusCode: 307 });
  },
});
