import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "next/navigation";

// The breadcrumb's "Renewals" crumb under Inquiries: the list lives in the Inquiries page's Renewals view.
export const Route = createFileRoute("/dashboard/inquiries/renewals/")({
  beforeLoad: () => redirect("/dashboard/inquiries?view=renewals"),
});
