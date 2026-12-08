import { createFileRoute } from "@tanstack/react-router";
import { TruckIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/settings/optimoroute/loading";
import { SendLoadToggle } from "@/app/(dashboard)/dashboard/settings/optimoroute/send-load-toggle";
import { PageHeader } from "@/components/ds";
import { Badge } from "@foundry/ui/badge";
import { loadOptimoRouteSettings } from "../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/optimoroute")({
  loader: () => loadOptimoRouteSettings(),
  pendingComponent: Loading,
  component: function OptimoRoute() {
    const { hasApiKey, sendLoad, driverCodes } = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        <PageHeader icon={TruckIcon} title="OptimoRoute" subtitle="Settings for the OptimoRoute plugin installed under Integrations." />
        <div className="space-y-2">
          <Badge variant={hasApiKey ? "default" : "destructive"}>{hasApiKey ? "Connected" : "Missing API key"}</Badge>
          {!hasApiKey ? <p className="text-muted-foreground text-sm">Set OPTIMOROUTE_API_KEY on the server to enable route dispatch.</p> : null}
        </div>
        <SendLoadToggle initial={sendLoad} />
        <div className="space-y-2">
          <h2 className="text-sm font-medium">Driver codes</h2>
          {driverCodes.length === 0 ? (
            <p className="text-muted-foreground text-sm">No driver codes configured yet.</p>
          ) : (
            <ul className="text-sm">
              {driverCodes.map(([serial, code]) => (
                <li key={serial} className="flex justify-between border-b py-1 last:border-0">
                  <span className="text-muted-foreground">{serial}</span>
                  <span>{code}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  },
});
