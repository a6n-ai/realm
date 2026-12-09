import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/settings/payments/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/settings/payments/$methodId", params: { methodId: "cash" } });
  },
});
