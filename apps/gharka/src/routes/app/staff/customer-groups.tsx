import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/customer-groups")({
  component: () => <NotPorted title="Customer groups" group="Engage" description="Saved customer segments for messages and discounts." />,
});
