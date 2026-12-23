import { createFileRoute, redirect } from "@tanstack/react-router";

// Only Discounts lives under catalog in xplorers; the breadcrumb links here.
export const Route = createFileRoute("/dashboard/catalog/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/catalog/discounts" });
  },
});
