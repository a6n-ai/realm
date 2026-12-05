import { createFileRoute, redirect } from "@tanstack/react-router";

// Old tab address of the Next page.
export const Route = createFileRoute("/dashboard/settings/integrations/payments")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/settings/payments", statusCode: 307 });
  },
});
