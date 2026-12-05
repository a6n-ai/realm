import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/discounts/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/dashboard/discounts/logs", search, statusCode: 307 });
  },
});
