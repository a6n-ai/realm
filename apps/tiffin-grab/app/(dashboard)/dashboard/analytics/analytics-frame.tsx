import type { ReactNode } from "react";
import { BarChart3Icon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";

export function AnalyticsFrame({ noAccess, tabs, filters, children }: { noAccess: boolean; tabs?: ReactNode; filters?: ReactNode; children?: ReactNode }) {
  return (
    <PageShell>
      <PageHeader icon={BarChart3Icon} title="Analytics" subtitle="Business performance across the app." />
      {noAccess ? (
        <Alert variant="destructive">
          <AlertTitle>No franchise access</AlertTitle>
          <AlertDescription>
            Your account isn&apos;t linked to any franchise, so there is no analytics to show. Ask an admin to add
            you to a franchise.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {tabs}
          {filters}
          <div className="flex min-w-0 flex-col gap-6">{children}</div>
        </>
      )}
    </PageShell>
  );
}
