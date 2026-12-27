"use client";
import { AlertTriangleIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { LoadFailed } from "@foundry/ui/load-failed";
import { PageShell, PageHeader, SectionCard } from "@/components/ds";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <PageShell>
      <PageHeader icon={AlertTriangleIcon} title="Something went wrong" />
      <SectionCard title="Error">
        <LoadFailed message="This page failed to load. Try again, or head back to the dashboard." onRetry={reset} />
        {error.digest ? <p className="text-muted-foreground mt-1 text-xs">Ref: {error.digest}</p> : null}
        <Button variant="outline" className="mt-3" render={<a href="/dashboard" />}>Back to dashboard</Button>
      </SectionCard>
    </PageShell>
  );
}
