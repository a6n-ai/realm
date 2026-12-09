import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";
import { invitesTarget } from "@/app/(dashboard)/dashboard/organization/redirects";

export const Route = createFileRoute("/dashboard/organization/invites")({
  beforeLoad: ({ search }) => redirect(invitesTarget(search as Record<string, string>)),
});
