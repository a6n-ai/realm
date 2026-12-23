import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/renewals")({
  component: () => <NotPorted title="Renewals" description="Plans ending soon and trials to convert." />,
});
