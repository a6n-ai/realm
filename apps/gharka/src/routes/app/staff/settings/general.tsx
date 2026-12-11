import { createFileRoute, redirect } from "@tanstack/react-router";

// Moved to Organization; old bookmarks keep their filters.
export const Route = createFileRoute("/app/staff/settings/general")({
  beforeLoad: ({ location }) => {
    throw redirect({ to: "/app/staff/organization", search: location.search as never });
  },
});
