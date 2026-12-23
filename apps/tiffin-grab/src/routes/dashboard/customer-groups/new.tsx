import { createFileRoute, redirect } from "@tanstack/react-router";

// Old links open the dialog on the list page.
export const Route = createFileRoute("/dashboard/customer-groups/new")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/customer-groups", search: { new: "1" }, statusCode: 307 });
  },
});
