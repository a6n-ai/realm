import { createFileRoute } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";
import { OwnerAssignmentForm } from "@/app/(dashboard)/dashboard/settings/owner-assignment/form";
import Loading from "@/app/(dashboard)/dashboard/settings/owner-assignment/loading";
import { PageHeader } from "@/components/ds";
import { loadOwnerAssignment } from "../../../lib/settings-pages.fns";

const ENTITIES = ["inquiry", "order", "ticket"] as const;

export const Route = createFileRoute("/dashboard/settings/owner-assignment")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loader: () => loadOwnerAssignment(),
  pendingComponent: Loading,
  component: function OwnerAssignment() {
    const data = Route.useLoaderData();
    const { entity } = Route.useSearch();
    return (
      <div className="grid gap-6">
        <PageHeader icon={UsersIcon} title="Owner assignment" subtitle="Who new leads, orders and tickets go to." />
        <OwnerAssignmentForm initialEntity={ENTITIES.find((e) => e === entity) ?? "inquiry"} {...data} />
      </div>
    );
  },
});
