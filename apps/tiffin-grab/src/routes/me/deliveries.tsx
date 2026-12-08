import { createFileRoute } from "@tanstack/react-router";
import { permanentRedirect } from "next/navigation";

// The deliveries hub is /me now. The raw query goes along: the router's parsed search keeps one value per name.
export const Route = createFileRoute("/me/deliveries")({
  beforeLoad: ({ location }) => permanentRedirect(location.searchStr ? `/me${location.searchStr}` : "/me"),
});
