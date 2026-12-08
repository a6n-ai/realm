import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/payments")({
  component: () => <NotPorted title="Payments" group="Money" description="Payments received, pending and refunded." />,
});
