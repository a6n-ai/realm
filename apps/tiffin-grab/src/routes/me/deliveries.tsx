import { createFileRoute } from "@tanstack/react-router";
import { permanentRedirect } from "@/lib/web/navigation";

// The raw query goes along: the router's parsed search keeps one value per name.
export const Route = createFileRoute("/me/deliveries")({
  beforeLoad: ({ location }) => permanentRedirect(location.searchStr ? `/me${location.searchStr}` : "/me"),
});
