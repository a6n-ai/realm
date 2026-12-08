import { createFileRoute, notFound } from "@tanstack/react-router";

// An address no page serves: the public shell's own not-found page, as Next's app/not-found.tsx gives.
export const Route = createFileRoute("/_site/$")({
  loader: () => {
    throw notFound();
  },
});
