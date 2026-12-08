import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/organization")({
  component: () => <NotPorted title="Organization" description="Business details, branches and delivery areas." />,
});
