import { createFileRoute } from "@tanstack/react-router";
import { CalendarDaysIcon } from "lucide-react";
import { PageHeader, PageShell } from "@foundry/design-system";
import { CalendarSkeleton } from "@/app/(dashboard)/dashboard/sessions/calendar-states";
import { ErrorView } from "@/app/(dashboard)/dashboard/sessions/error-view";
import { SessionsView } from "@/app/(dashboard)/dashboard/sessions/sessions-view";
import { studioSearch } from "@/lib/studio/search";
import { loadSessions } from "../../../lib/sessions.fns";

export const Route = createFileRoute("/dashboard/sessions/")({
  validateSearch: studioSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadSessions({ data: deps }),
  pendingComponent: () => (
    <PageShell>
      <PageHeader icon={CalendarDaysIcon} title="Sessions" subtitle="One day on the calendar. Pick a class, put it on a date. Ended days stay here." />
      <CalendarSkeleton />
    </PageShell>
  ),
  errorComponent: ErrorView,
  component: function SessionsPage() {
    return <SessionsView {...Route.useLoaderData()} />;
  },
});
