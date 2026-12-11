import { createFileRoute, redirect } from "@tanstack/react-router";

// Moved to Organization; old bookmarks keep their filters.
export const Route = createFileRoute("/app/staff/settings/roles")({
  beforeLoad: ({ location }) => {
    throw redirect({ to: "/app/staff/organization/roles", search: location.search as never });
  },
});
