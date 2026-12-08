import { createFileRoute } from "@tanstack/react-router";
import { CopyCode } from "@/app/(auth)/magic-link/copy-code";
import { loadMagicCode } from "../../lib/auth-pages.fns";

export const Route = createFileRoute("/_auth/magic-link")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ t: search.t }),
  loader: ({ deps }) => loadMagicCode({ data: deps }),
  // Shows a live code: never indexed, and the token never leaves in a referrer.
  head: () => ({ meta: [{ title: "Your code" }, { name: "referrer", content: "no-referrer" }, { name: "robots", content: "noindex" }] }),
  component: function MagicLink() {
    return <CopyCode code={Route.useLoaderData().code} />;
  },
});
