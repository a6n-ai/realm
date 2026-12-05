import { createFileRoute, redirect } from "@tanstack/react-router";

// Drafts are created by the "New campaign" button (a form post). An old link or bookmark lands on the list.
export const Route = createFileRoute("/dashboard/notifications/campaigns/new")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/notifications/campaigns", statusCode: 307 });
  },
});
