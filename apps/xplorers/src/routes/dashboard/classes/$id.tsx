import { createFileRoute } from "@tanstack/react-router";
import { ShapesIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { ClassEditView } from "@/app/(dashboard)/dashboard/classes/class-edit-view";
import { studioSearch } from "@/lib/studio/search";
import { loadEditClass } from "../../../lib/classes.fns";

export const Route = createFileRoute("/dashboard/classes/$id")({
  validateSearch: studioSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps }) => loadEditClass({ data: { id: params.id, search: deps } }),
  pendingComponent: () => <LoadingView icon={ShapesIcon} title="Class" layout="form" />,
  component: function EditClassPage() {
    return <ClassEditView {...Route.useLoaderData()} />;
  },
});
