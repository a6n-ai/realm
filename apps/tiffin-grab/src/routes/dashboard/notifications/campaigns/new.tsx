import { createFileRoute, redirect } from "@tanstack/react-router";

// Drafts are created by a form post; old bookmarks land on the list.
export const Route = createFileRoute("/dashboard/notifications/campaigns/new")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/notifications/campaigns", statusCode: 307 });
  },
});
