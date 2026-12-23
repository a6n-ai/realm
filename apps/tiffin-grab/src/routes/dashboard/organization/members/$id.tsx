import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";
import { loadMemberPageHref } from "../../../../lib/organization.fns";

export const Route = createFileRoute("/dashboard/organization/members/$id")({
  beforeLoad: async ({ params }) => redirect(await loadMemberPageHref({ data: params.id })),
});
