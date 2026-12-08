import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/discounts")({
  component: () => <NotPorted title="Discounts" group="Money" description="Coupons and automatic discounts." />,
});
