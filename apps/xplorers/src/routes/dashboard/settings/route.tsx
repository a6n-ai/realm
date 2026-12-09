import { createFileRoute, Outlet } from "@tanstack/react-router";
import { SettingsLayoutView } from "@/app/(dashboard)/dashboard/settings/settings-layout-view";
import { checkSettingsAccess } from "../../../lib/settings.fns";

export const Route = createFileRoute("/dashboard/settings")({
  beforeLoad: async ({ preload }) => {
    if (!preload) await checkSettingsAccess();
  },
  component: function Settings() {
    return (
      <SettingsLayoutView>
        <Outlet />
      </SettingsLayoutView>
    );
  },
});
