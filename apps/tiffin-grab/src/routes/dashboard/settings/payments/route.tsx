import { createFileRoute, Outlet } from "@tanstack/react-router";
import { ReceiptIcon, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/ds";
import { pluginAt } from "@/lib/plugins";
import { usePathname } from "@/lib/web/navigation";

export const Route = createFileRoute("/dashboard/settings/payments")({
  component: function Frame() {
    const pathname = usePathname();
    const plugin = pluginAt(pathname);
    return (
      <div className="grid gap-6">
        {plugin ? (
          <PageHeader icon={plugin.icon as LucideIcon} title={plugin.label} subtitle={plugin.description} />
        ) : pathname.endsWith("/checkout-rules") ? (
          <PageHeader icon={ReceiptIcon} title="Taxes" subtitle="The sales tax every order follows, by delivery province." />
        ) : null}
        <div className="min-w-0"><Outlet /></div>
      </div>
    );
  },
});
