import { createFileRoute } from "@tanstack/react-router";
import { SuppressedTable } from "@/app/(dashboard)/dashboard/notifications/logs/suppressed-table";
import Loading from "@/app/(dashboard)/dashboard/notifications/unsubscribed/loading";
import { UnsubscribedChrome } from "@/app/(dashboard)/dashboard/notifications/unsubscribed/unsubscribed-chrome";
import { SUPPRESSED_SPEC } from "@/lib/notifications/list-specs";
import { loadUnsubscribed } from "../../../lib/notifications.fns";

export const Route = createFileRoute("/dashboard/notifications/unsubscribed")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadUnsubscribed({ data: deps.query }),
  pendingComponent: Loading,
  component: function UnsubscribedPage() {
    const { summary, table } = Route.useLoaderData();
    const query = new URLSearchParams(Object.entries(Route.useSearch() as Record<string, string>).filter((e) => !!e[1])).toString();
    return <UnsubscribedChrome summary={summary} query={query} list={<SuppressedTable spec={SUPPRESSED_SPEC} {...table} />} />;
  },
});
