import { createFileRoute, redirect } from "@tanstack/react-router";

// Index has no content; the layout owns the sub-tabs. Same shape as tiffin-grab.
export const Route = createFileRoute("/dashboard/discounts/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/catalog/discounts" });
  },
});
