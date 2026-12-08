import { createFileRoute, redirect } from "@tanstack/react-router";

// The wizard lives in a dialog on the list page; old links open it.
export const Route = createFileRoute("/dashboard/customer-groups/new")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/customer-groups", search: { new: "1" }, statusCode: 307 });
  },
});
