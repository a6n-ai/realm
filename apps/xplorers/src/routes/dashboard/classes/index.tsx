import { createFileRoute } from "@tanstack/react-router";
import { ShapesIcon } from "lucide-react";
import { LoadingView } from "@/app/(dashboard)/dashboard/loading-view";
import { ClassesView } from "@/app/(dashboard)/dashboard/classes/classes-view";
import { studioSearch } from "@/lib/studio/search";
import { loadClasses } from "../../../lib/classes.fns";

export const Route = createFileRoute("/dashboard/classes/")({
  validateSearch: studioSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadClasses({ data: deps }),
  pendingComponent: () => <LoadingView icon={ShapesIcon} title="Classes" subtitle="The catalog. Name, clock, photos, capacity. Schedule days from Sessions." layout="list" columns={5} />,
  component: function ClassesPage() {
    return <ClassesView {...Route.useLoaderData()} />;
  },
});
