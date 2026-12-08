import { createFileRoute } from "@tanstack/react-router";
import OrganizationError from "@/app/(dashboard)/dashboard/organization/error";
import Loading from "@/app/(dashboard)/dashboard/organization/people/(index)/loading";
import { PeopleView } from "@/app/(dashboard)/dashboard/organization/people/people-view";
import { segmentFailed } from "../../../../components/segment-failed";
import { loadPeople } from "../../../../lib/organization.fns";

export const Route = createFileRoute("/dashboard/organization/people/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadPeople({ data: deps.query }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(OrganizationError),
  component: function PeoplePage() {
    return <PeopleView {...Route.useLoaderData()} />;
  },
});
