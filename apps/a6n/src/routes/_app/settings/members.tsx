import { createFileRoute, redirect } from "@tanstack/react-router";

// Moved to Organization; old bookmarks keep their filters.
export const Route = createFileRoute("/_app/settings/members")({
  beforeLoad: ({ location }) => {
    throw redirect({ to: "/organization/members", search: location.search as never });
  },
});
