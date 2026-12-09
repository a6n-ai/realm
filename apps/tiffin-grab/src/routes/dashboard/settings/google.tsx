import { createFileRoute } from "@tanstack/react-router";
import { CloudIcon } from "lucide-react";
import Link from "@/lib/web/link";
import { GoogleKeyForm, TestGoogleConnection } from "@/app/(dashboard)/dashboard/settings/google/google-form";
import Loading from "@/app/(dashboard)/dashboard/settings/google/loading";
import { PageHeader, SectionCard } from "@/components/ds";
import { AdminNotice } from "@/components/ds/admin-notice";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { loadGoogle } from "../../../lib/settings-secrets.fns";

const SETUP = [
  "Create a project in Google Cloud.",
  "Enable Places API (New) and Merchant API.",
  "Create a service account. Do not give it the Owner or Editor role. Grant it Service Usage Consumer.",
  "Create a JSON key for it and upload the file here.",
  "Set a quota limit on Places API (New), which Google bills per call.",
];

export const Route = createFileRoute("/dashboard/settings/google")({
  loader: () => loadGoogle(),
  pendingComponent: Loading,
  component: Google,
});

function Google() {
  const s = Route.useLoaderData();
  const badge = !s.hasKey ? (
    <Badge variant="warning">Not connected</Badge>
  ) : s.keyReadable ? (
    <Badge variant="success">Connected</Badge>
  ) : (
    <Badge variant="danger">Key unreadable</Badge>
  );

  return (
    <div className="grid gap-6">
      <PageHeader icon={CloudIcon} title="Google" subtitle="One Google Cloud project for the Google plugins." />

      {!s.installed ? (
        <AdminNotice tone="warning" title="Google is not installed" action={<Button variant="outline" size="sm" render={<Link href="/dashboard/settings/integrations" />}>Open marketplace</Button>}>
          Install it from the marketplace before uploading a key.
        </AdminNotice>
      ) : null}
      {!s.hasEncryptionKey ? (
        <AdminNotice tone="warning" title="Encryption key missing or invalid">
          Set INTEGRATIONS_ENCRYPTION_KEY on the server to a 32-byte base64 key before uploading a key.
        </AdminNotice>
      ) : s.hasKey && !s.keyReadable ? (
        <AdminNotice tone="danger" title="Saved key cannot be read">
          The encryption key changed since it was saved. Upload the file again.
        </AdminNotice>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Connection" subtitle="The service account Google features sign in with." action={badge}>
          <div className="flex flex-col gap-4">
            {s.projectId ? (
              <dl className="flex flex-col gap-3 text-sm">
                <div className="flex flex-col gap-1">
                  <dt className="text-muted-foreground text-xs">Project</dt>
                  <dd className="break-all">{s.projectId}</dd>
                </div>
                <div className="flex flex-col gap-1">
                  <dt className="text-muted-foreground text-xs">Service account</dt>
                  <dd className="break-all">{s.clientEmail}</dd>
                </div>
              </dl>
            ) : null}
            <GoogleKeyForm hasKey={s.hasKey} disabled={!s.installed || !s.hasEncryptionKey} />
          </div>
        </SectionCard>

        <SectionCard title="Check the connection" subtitle="Asks Google for a token with the saved key.">
          <TestGoogleConnection ready={s.installed && s.keyReadable} />
        </SectionCard>
      </div>

      <SectionCard title="Set up in Google Cloud">
        <ol className="text-muted-foreground flex list-decimal flex-col gap-2 pl-5 text-sm">
          {SETUP.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </SectionCard>
    </div>
  );
}
