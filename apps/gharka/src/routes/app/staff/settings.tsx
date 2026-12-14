import { useConsoleRouter } from "@foundry/ui/admin/router";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageHeader } from "../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/settings")({ component: SettingsLayout });

const SETTINGS = "/app/staff/settings";
const PAGES: Record<string, string> = { general: "General", cutoff: "Cutoff", kitchen: "Kitchen", holidays: "Holidays", "order-periods": "Order periods", "portion-sizes": "Portion sizes", "lead-sources": "Lead sources", support: "Support", promotions: "Promotions", "owner-assignment": "Owner assignment", integrations: "Integrations", import: "Import workbook", account: "Account" };

function SettingsLayout() {
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  const page = PAGES[pathname.split("/settings/")[1] ?? ""];
  if (!page) {
    return (
      <>
        <PageHeader crumbs={[{ label: "Settings" }]} />
        <Outlet />
      </>
    );
  }
  return (
    <>
      <PageHeader crumbs={[{ label: "Settings", to: SETTINGS }, { label: page }]} />
      <div className="grid min-w-0 content-start gap-6 px-4 pb-8">
        <Outlet />
      </div>
    </>
  );
}
