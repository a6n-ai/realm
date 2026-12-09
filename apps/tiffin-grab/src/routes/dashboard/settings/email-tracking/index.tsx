import { createFileRoute } from "@tanstack/react-router";
import { InfoIcon } from "lucide-react";
import Link from "@/lib/web/link";
import Loading from "@/app/(dashboard)/dashboard/settings/email-tracking/(index)/loading";
import { trackedStatus } from "@/app/(dashboard)/dashboard/settings/email-tracking/event-names";
import { SectionCard } from "@/components/ds";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Button } from "@foundry/ui/button";
import { loadTrackingSummary } from "../../../../lib/settings-secrets.fns";

const STEPS = [
  "Every email records when it was sent, delivered, bounced or marked as spam. You can see this in Notifications → Logs.",
  "For emails you choose, we also record when it was opened and when a link was clicked.",
  "Opens are a best guess — some mail apps load images automatically, others block them. Clicks are reliable.",
  "Login and security emails are never tracked, so they don't land in spam.",
];

export const Route = createFileRoute("/dashboard/settings/email-tracking/")({
  loader: () => loadTrackingSummary(),
  pendingComponent: Loading,
  component: HowItWorks,
});

function TrackedStatus({ count, available }: { count: number; available: boolean }) {
  return (
    <Alert variant="info">
      <InfoIcon />
      <AlertDescription>
        {trackedStatus(count, available)}
        {available && (
          <Button variant="link" size="sm" render={<Link href="/dashboard/settings/email-tracking/tracked" />}>{count > 0 ? "Change" : "Choose emails"}</Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

function HowItWorks() {
  const summary = Route.useLoaderData();
  return (
    <SectionCard title="How email tracking works">
      <div className="flex flex-col gap-4">
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
          {STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        {summary ? <TrackedStatus {...summary} /> : null}
      </div>
    </SectionCard>
  );
}
