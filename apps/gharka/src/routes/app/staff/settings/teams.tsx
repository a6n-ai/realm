import { createFileRoute, redirect } from "@tanstack/react-router";

// Moved to Organization; old bookmarks keep their filters.
export const Route = createFileRoute("/app/staff/settings/teams")({
  beforeLoad: ({ location }) => {
    throw redirect({ to: "/app/staff/organization/teams", search: location.search as never });
  },
});
