import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";

// The breadcrumb's "Renewals" crumb lands here.
export const Route = createFileRoute("/dashboard/inquiries/renewals/")({
  beforeLoad: () => redirect("/dashboard/inquiries?view=renewals"),
});
