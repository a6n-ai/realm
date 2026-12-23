import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";

// Keeps old links working.
export const Route = createFileRoute("/dashboard/customers/$id/payments")({
  beforeLoad: ({ params, location }) => redirect(`/dashboard/customers/${params.id}/orders${location.searchStr}`),
});
