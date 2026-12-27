import { useConsoleRouter } from "@foundry/ui/admin/router";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PLUGINS } from "../../../lib/plugins";
import { PageHeader } from "../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/settings")({ component: SettingsLayout });

const SETTINGS = "/app/staff/settings";
const MARKETPLACE = `${SETTINGS}/integrations`;
// Plugin pages sit under Integrations, so their breadcrumb leads back to the cards.
const PLUGIN_PAGES = Object.fromEntries(PLUGINS.map((p) => [p.settingsHref, p.label]));
const PAGES: Record<string, string> = { general: "General", cutoff: "Cutoff", kitchen: "Kitchen", holidays: "Holidays", "lead-sources": "Lead sources", support: "Support", promotions: "Promotions", "owner-assignment": "Owner assignment", integrations: "Integrations", import: "Import workbook", "catalogue-guide": "Catalogue guide", account: "Account" };

function SettingsLayout() {
  const pathname = useConsoleRouter().usePathname().replace(/\/$/, "");
  const plugin = PLUGIN_PAGES[pathname];
  const page = plugin ?? PAGES[pathname.split("/settings/")[1] ?? ""];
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
      <PageHeader
        title={pathname === MARKETPLACE ? "Plugin marketplace" : undefined}
        crumbs={[{ label: "Settings", to: SETTINGS }, ...(plugin ? [{ label: "Integrations", to: MARKETPLACE }] : []), { label: page }]}
      />
      <div className="grid min-w-0 content-start gap-6 px-4 pb-8">
        <Outlet />
      </div>
    </>
  );
}
