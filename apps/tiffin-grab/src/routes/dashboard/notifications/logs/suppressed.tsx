import { createFileRoute, redirect } from "@tanstack/react-router";

// Moved to its own tab; old links and bookmarks keep their filters.
export const Route = createFileRoute("/dashboard/notifications/logs/suppressed")({
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/dashboard/notifications/unsubscribed", search: search as Record<string, string>, statusCode: 307 });
  },
});
