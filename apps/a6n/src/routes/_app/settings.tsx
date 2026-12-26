import { useConsoleRouter } from "@foundry/ui/admin/router";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageHeader } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/settings")({ component: SettingsLayout });

function SettingsLayout() {
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  if (pathname !== "/settings/account") {
    return (
      <>
        <PageHeader crumbs={[{ label: "Settings" }]} />
        <Outlet />
      </>
    );
  }
  return (
    <>
      <PageHeader crumbs={[{ label: "Settings", to: "/settings" }, { label: "Account" }]} />
      <div className="grid min-w-0 content-start gap-6 px-4 pb-8">
        <Outlet />
      </div>
    </>
  );
}
