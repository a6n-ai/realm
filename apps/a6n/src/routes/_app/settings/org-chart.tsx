import { createFileRoute, redirect } from "@tanstack/react-router";

// Moved to Organization; old bookmarks keep their filters.
export const Route = createFileRoute("/_app/settings/org-chart")({
  beforeLoad: ({ location }) => {
    throw redirect({ to: "/organization/org-chart", search: location.search as never });
  },
});
