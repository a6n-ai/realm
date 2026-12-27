import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { Panel } from "@foundry/ui/admin/panel";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { MailQuestionIcon } from "lucide-react";
import { useState } from "react";
import { refusalText } from "../../../../../components/campaigns/refusal-text";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { PageHeader } from "../../../../../components/shell/page-header";
import { errorText } from "../../../../../lib/error-copy";
import { resetTemplateFn, saveTemplateFn, templateFn } from "../../../../../lib/notify/notify.fns";
import { previewTemplate } from "../../../../../lib/notify/templates";
import type { NotifyEvent } from "../../../../../lib/notify/outbox";

// What the mail always carries, whatever staff write: it is not template text.
const ADDED: Partial<Record<string, string>> = {
  sign_in_code: "code",
  email_verification_code: "code",
  password_reset_code: "code",
  staff_invite: "invite button",
};
export const Route = createFileRoute("/app/staff/notifications/templates/$event")({
  loader: ({ params }) => templateFn({ data: { event: params.event } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Template" crumbs={[{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Templates", to: "/app/staff/notifications/templates" }, { label: "Template" }]} />
      <PageLoading layout="form" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: TemplatePage,
});

function TemplatePage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  if (!data.template)
    return (
      <>
        <PageHeader title="Template" crumbs={[{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Templates", to: "/app/staff/notifications/templates" }]} />
        <EmptyState icon={MailQuestionIcon} title="No such email" description="That email is not one of the automatic emails." />
      </>
    );
  return <Editor key={`${data.template.event}|${data.template.customised}`} t={data.template} canWrite={data.canWrite} />;
}

type Loaded = NonNullable<NonNullable<Awaited<ReturnType<typeof templateFn>>>["template"]>;

function Editor({ t, canWrite }: { t: Loaded; canWrite: boolean }) {
  const router = useRouter();
  const [subject, setSubject] = useState(t.template.subject);
  const [body, setBody] = useState(t.template.body);
  const [details, setDetails] = useState(t.template.details ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = previewTemplate(t.event as NotifyEvent, { subject, body, details });
  const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Templates", to: "/app/staff/notifications/templates" }, { label: t.label }];

  async function run(fn: () => Promise<{ ok: boolean } | undefined>, done: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r && !r.ok) return setError(unknownWords(r));
      toast.success(done);
      await router.invalidate();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const save = () => run(() => saveTemplateFn({ data: { event: t.event, subject, body, details } }), "Wording saved");
  const reset = () => run(() => resetTemplateFn({ data: { event: t.event } }), "Back to the built-in wording");

  return (
    <>
      <PageHeader title={t.label} crumbs={crumbs} />
      <div className="grid gap-6 px-4 pb-8 lg:grid-cols-2">
        <form
          className="grid content-start gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canWrite) void save();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="tpl-subject">Subject</Label>
            <Input id="tpl-subject" value={subject} maxLength={200} disabled={!canWrite} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="tpl-body">Message</Label>
            <Textarea id="tpl-body" rows={10} value={body} maxLength={5000} disabled={!canWrite} onChange={(e) => setBody(e.target.value)} />
            <p className="text-xs text-muted-foreground">Leave a blank line between paragraphs.</p>
            {ADDED[t.event] && <p className="text-xs text-muted-foreground">The {ADDED[t.event]} is added after the first paragraph automatically.</p>}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="tpl-details">Summary card</Label>
            <Textarea id="tpl-details" rows={4} value={details} maxLength={2000} disabled={!canWrite} placeholder={"Plan: {{planName}}\nTotal: {{total}}"} onChange={(e) => setDetails(e.target.value)} />
            <p className="text-xs text-muted-foreground">One row per line, as Label: detail. Leave it empty for no card.</p>
          </div>
          <div className="grid gap-1.5">
            <p className="text-sm font-medium">Details you can add</p>
            <div className="flex flex-wrap gap-1.5">
              {t.variables.map((v) => (
                <Button key={v.key} type="button" variant="outline" size="sm" disabled={!canWrite} title={`${v.label}, for example: ${v.sample}`} onClick={() => setBody((b) => `${b}${b && !b.endsWith(" ") && !b.endsWith("\n") ? " " : ""}{{${v.key}}}`)}>
                  {v.label}
                </Button>
              ))}
            </div>
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {canWrite ? (
            <div className="flex justify-end gap-2">
              {t.customised ? (
                <Button type="button" variant="outline" disabled={busy} onClick={() => void reset()}>
                  Use built-in wording
                </Button>
              ) : null}
              <Button type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save wording"}
              </Button>
            </div>
          ) : null}
        </form>
        <Panel>
          <div className="grid gap-3 p-4 text-sm">
            <p className="text-xs text-muted-foreground">Preview, with example details</p>
            <p className="font-medium">{preview.subject || "(no subject)"}</p>
            {/* Same order as the email: greeting, card, then the message. */}
            {preview.paragraphs.flatMap((p, i) => [
              <p key={i} className="whitespace-pre-line">
                {p}
              </p>,
              i === 0 && preview.rows.length ? (
                <dl key="card" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg bg-muted p-3">
                  {preview.rows.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="text-right font-medium tabular-nums">{v}</dd>
                    </div>
                  ))}
                </dl>
              ) : null,
            ])}
          </div>
        </Panel>
      </div>
    </>
  );
}

// A refusal from the save names the details the email cannot fill.
function unknownWords(r: object): string {
  const x = r as { code?: string; unknown?: string[] };
  if (x.code === "unknown_variable") return `This email has no detail called ${x.unknown?.map((k) => `"${k}"`).join(", ")}. Use the buttons to add one.`;
  if (x.code === "empty") return "Write a subject and a message.";
  return refusalText(r as { code: string });
}
