import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";

export const Route = createFileRoute("/dashboard/organization/access")({
  beforeLoad: () => redirect("/dashboard/organization/people"),
});
