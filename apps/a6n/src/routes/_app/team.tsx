import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/team")({
  beforeLoad: ({ location }) => {
    throw redirect({ to: "/organization/members", search: location.search as never });
  },
});
