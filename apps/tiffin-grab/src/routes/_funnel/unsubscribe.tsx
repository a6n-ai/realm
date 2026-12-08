import { createFileRoute } from "@tanstack/react-router";
import { UnsubscribeView } from "@/components/notifications/unsubscribe-view";
import { applyUnsubscribeLink } from "../../lib/funnel-pages.fns";

export const Route = createFileRoute("/_funnel/unsubscribe")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => search,
  preload: false,
  loader: ({ deps }) => applyUnsubscribeLink({ data: deps }),
  component: function Unsubscribe() {
    return <UnsubscribeView {...Route.useLoaderData()} />;
  },
});
