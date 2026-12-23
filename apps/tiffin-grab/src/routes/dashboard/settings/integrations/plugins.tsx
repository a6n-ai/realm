import { createFileRoute, redirect } from "@tanstack/react-router";

// Old tab address.
export const Route = createFileRoute("/dashboard/settings/integrations/plugins")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/settings/integrations", statusCode: 307 });
  },
});
