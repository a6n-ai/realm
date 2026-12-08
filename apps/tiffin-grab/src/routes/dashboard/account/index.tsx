import { createFileRoute, redirect } from "@tanstack/react-router";

// next.config.ts redirects /dashboard/account to the profile section.
export const Route = createFileRoute("/dashboard/account/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/account/profile", statusCode: 307 });
  },
});
