import { createFileRoute } from "@tanstack/react-router";
import { ShapesIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { ClassNewView } from "@/app/(dashboard)/dashboard/classes/class-new-view";
import { loadNewClass } from "../../../lib/classes.fns";

export const Route = createFileRoute("/dashboard/classes/new")({
  loader: () => loadNewClass(),
  pendingComponent: () => <LoadingView icon={ShapesIcon} title="New class" layout="form" />,
  component: function NewClassPage() {
    return <ClassNewView {...Route.useLoaderData()} />;
  },
});
