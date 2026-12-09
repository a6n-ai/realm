import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";

export const Route = createFileRoute("/dashboard/organization/")({
  beforeLoad: () => redirect("/dashboard/organization/overview"),
});
