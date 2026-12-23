import { createFileRoute, redirect } from "@tanstack/react-router";
import { getSiteUrls } from "../../lib/site.fns";

// An account is made inside the plan flow, so there is no sign-up page of its own.
export const Route = createFileRoute("/app/signup")({
  beforeLoad: async () => {
    const { publicUrl } = await getSiteUrls();
    throw redirect({ href: new URL("/plan", publicUrl).href });
  },
});
