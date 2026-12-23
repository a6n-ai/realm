import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";
import { membersTarget } from "@/app/(dashboard)/dashboard/organization/redirects";

export const Route = createFileRoute("/dashboard/organization/members/")({
  beforeLoad: ({ search }) => redirect(membersTarget(search as Record<string, string>)),
});
