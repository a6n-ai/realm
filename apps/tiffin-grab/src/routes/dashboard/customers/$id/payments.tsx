import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "next/navigation";

// Payments merged into the Orders tab ("Orders & payments"); old links keep working.
export const Route = createFileRoute("/dashboard/customers/$id/payments")({
  beforeLoad: ({ params, location }) => redirect(`/dashboard/customers/${params.id}/orders${location.searchStr}`),
});
