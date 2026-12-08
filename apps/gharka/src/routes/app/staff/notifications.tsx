import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/notifications")({
  component: () => <NotPorted title="Notifications" group="Engage" description="Messages sent to customers by email, SMS and WhatsApp." />,
});
