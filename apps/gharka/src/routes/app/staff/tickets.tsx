import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/tickets")({
  component: () => <NotPorted title="Tickets" description="Customer support requests and replies." />,
});
