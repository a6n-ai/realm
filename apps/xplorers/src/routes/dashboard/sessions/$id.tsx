import { createFileRoute } from "@tanstack/react-router";
import { CalendarDaysIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { ErrorView } from "@/app/(dashboard)/dashboard/sessions/error-view";
import { SessionDetailView } from "@/app/(dashboard)/dashboard/sessions/session-detail-view";
import { loadSession } from "../../../lib/sessions.fns";

export const Route = createFileRoute("/dashboard/sessions/$id")({
  loader: ({ params }) => loadSession({ data: params.id }),
  pendingComponent: () => <LoadingView icon={CalendarDaysIcon} title="Session" layout="detail" />,
  errorComponent: ErrorView,
  component: function SessionPage() {
    return <SessionDetailView {...Route.useLoaderData()} />;
  },
});
