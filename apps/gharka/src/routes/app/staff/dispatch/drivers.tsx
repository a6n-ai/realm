import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/dispatch/drivers")({
  component: () => <NotPorted group="Dispatch" title="Drivers" />,
});
