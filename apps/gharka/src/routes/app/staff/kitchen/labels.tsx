import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/kitchen/labels")({
  component: () => <NotPorted title="Daily labels" group="Kitchen" description="Packing labels for each day's tiffins, per customer and meal." />,
});
