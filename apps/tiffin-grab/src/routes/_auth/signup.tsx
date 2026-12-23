import { createFileRoute } from "@tanstack/react-router";
import { permanentRedirect } from "@/lib/web/navigation";
import { signupTarget } from "@/lib/auth/signup-target";

export const Route = createFileRoute("/_auth/signup")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  beforeLoad: ({ search }) => permanentRedirect(signupTarget(search.ref)),
});
