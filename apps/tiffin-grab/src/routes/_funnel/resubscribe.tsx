import { createFileRoute } from "@tanstack/react-router";
import { ResubscribeView } from "@/components/notifications/resubscribe-view";

export const Route = createFileRoute("/_funnel/resubscribe")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  component: function Resubscribe() {
    const { address, token } = Route.useSearch();
    return <ResubscribeView address={address} token={token} />;
  },
});
