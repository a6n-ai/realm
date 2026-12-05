import { createFileRoute } from "@tanstack/react-router";
import OrganizationError from "@/app/(dashboard)/dashboard/organization/error";
import Loading from "@/app/(dashboard)/dashboard/organization/people/[id]/loading";
import { PersonFrame } from "@/app/(dashboard)/dashboard/organization/people/person-frame";
import { PersonView } from "@/app/(dashboard)/dashboard/organization/people/person-view";
import { segmentFailed } from "../../../../components/segment-failed";
import { loadPerson } from "../../../../lib/organization.fns";

export const Route = createFileRoute("/dashboard/organization/people/$id")({
  loader: ({ params }) => loadPerson({ data: params.id }),
  pendingComponent: Loading,
  errorComponent: segmentFailed(OrganizationError),
  component: function PersonPage() {
    const person = Route.useLoaderData();
    return (
      <PersonFrame>
        <PersonView key={person.data.access.id} {...person} />
      </PersonFrame>
    );
  },
});
