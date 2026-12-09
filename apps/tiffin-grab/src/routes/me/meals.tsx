import { createFileRoute } from "@tanstack/react-router";
import { permanentRedirect } from "@/lib/web/navigation";
import { mealsTarget } from "@/lib/account/legacy-redirects";

export const Route = createFileRoute("/me/meals")({
  beforeLoad: ({ location }) => permanentRedirect(mealsTarget((location.search as { date?: string }).date)),
});
