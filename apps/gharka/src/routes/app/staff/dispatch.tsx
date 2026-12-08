import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/dispatch")({
  component: () => <NotPorted title="Dispatch" description="Each day's deliveries, grouped into routes for drivers." />,
});
