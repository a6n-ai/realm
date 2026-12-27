import { createFileRoute, useRouter } from "@tanstack/react-router";
import { saveTrackedTypes } from "@/app/(dashboard)/dashboard/settings/email-tracking/actions";
import { TrackedEmailsForm } from "@/app/(dashboard)/dashboard/settings/email-tracking/email-tracking-section";
import Loading from "@/app/(dashboard)/dashboard/settings/email-tracking/tracked/loading";
import { LoadFailed } from "@foundry/ui/load-failed";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { loadTrackedEmails } from "../../../../lib/settings-secrets.fns";

export const Route = createFileRoute("/dashboard/settings/email-tracking/tracked")({
  loader: () => loadTrackedEmails(),
  pendingComponent: Loading,
  component: Tracked,
});

function TrackedData() {
  const router = useRouter();
  const { available, types } = Route.useLoaderData();
  if (!available) {
    return (
      <Alert variant="info">
        <AlertDescription>Open and click tracking isn&apos;t set up for this app yet. Ask your developer to enable it.</AlertDescription>
      </Alert>
    );
  }
  if (types === null) return <LoadFailed message="Couldn't load your email settings." onRetry={() => void router.invalidate()} />;
  return <TrackedEmailsForm types={types} onSave={saveTrackedTypes} />;
}

function Tracked() {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        Turn on the emails that should also record opens and clicks. Applies to emails sent from now on.
      </p>
      <TrackedData />
    </div>
  );
}
