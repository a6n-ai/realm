import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/analytics")({
  component: () => <NotPorted title="Analytics" group="Insights" description="Revenue, orders and kitchen numbers over time." />,
});
