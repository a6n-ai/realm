import { createFileRoute } from "@tanstack/react-router";
import { CalendarDaysIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { ErrorView } from "@/app/(dashboard)/dashboard/sessions/error-view";
import { SessionNewView } from "@/app/(dashboard)/dashboard/sessions/session-new-view";
import { loadNewSession } from "../../../lib/sessions.fns";

export const Route = createFileRoute("/dashboard/sessions/new")({
  validateSearch: (s: Record<string, unknown>) => ({
    date: typeof s.date === "string" ? s.date : undefined,
    class: typeof s.class === "string" ? s.class : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadNewSession({ data: deps }),
  pendingComponent: () => <LoadingView icon={CalendarDaysIcon} title="New session" subtitle="Pick a class and a day. The clock and capacity come from the class." layout="form" />,
  errorComponent: ErrorView,
  component: function NewSessionPage() {
    return <SessionNewView {...Route.useLoaderData()} />;
  },
});
