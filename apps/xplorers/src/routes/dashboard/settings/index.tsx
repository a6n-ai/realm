import { createFileRoute } from "@tanstack/react-router";
import { SettingsHomeView } from "@/app/(dashboard)/dashboard/settings/settings-home-view";

// No loader: the page shows fixed links, and the layout route's beforeLoad asks for the admin role.
export const Route = createFileRoute("/dashboard/settings/")({
  component: SettingsHomeView,
});
