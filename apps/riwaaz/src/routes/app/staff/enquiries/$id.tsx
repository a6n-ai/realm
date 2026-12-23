import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { runAction } from "@foundry/ui/admin/run-action";
import { Textarea } from "@foundry/ui/admin/textarea";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import { EnquiryDialog, LOST_LABEL, OwnerDialog, STAGE_LABEL, StageDialog } from "../../../../components/enquiries/forms";
import { Choice } from "../../../../components/page/fields";
import { PageHeader } from "../../../../components/shell/page-header";
import { addNoteFn, enquiryFn } from "../../../../lib/enquiries/enquiries.fns";
import { NOTE_TYPES } from "../../../../lib/enquiries/schemas";
import type { EnquiryActivityRow } from "../../../../lib/enquiries/service";
import { errorText } from "../../../../lib/error-copy";
import { sourceName } from "../../../../lib/lead-sources/schemas";

export const Route = createFileRoute("/app/staff/enquiries/$id")({
  loader: ({ params }) => enquiryFn({ data: { id: params.id } }),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: EnquiryPage,
});

const NOTE_LABEL = { note: "Note", call: "Call", whatsapp: "WhatsApp", email: "Email" } as const;
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

function describe(a: EnquiryActivityRow): string {
  switch (a.type) {
    case "created":
      return "Enquiry added";
    case "stage": {
      const to = STAGE_LABEL[a.data?.to as keyof typeof STAGE_LABEL] ?? String(a.data?.to);
      const why = a.data?.reason ? ` · ${LOST_LABEL[a.data.reason as keyof typeof LOST_LABEL] ?? a.data.reason}` : "";
      const follow = a.data?.followUp ? ` · follow up ${a.data.followUp}` : "";
      return `Moved to ${to}${why}${follow}`;
    }
    case "owner":
      return a.data?.ownerId ? "Owner changed" : "Owner cleared";
    default:
      return NOTE_LABEL[a.type as keyof typeof NOTE_LABEL] ?? a.type;
  }
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children || "—"}</dd>
    </div>
  );
}

function LogForm({ id }: { id: string }) {
  const router = useRouter();
  const [type, setType] = useState<(typeof NOTE_TYPES)[number]>("call");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    await runAction(() => addNoteFn({ data: { id, type, note } }), `${NOTE_LABEL[type]} logged`, () => router.invalidate(), errorText);
    setNote("");
    setPending(false);
  }
  return (
    <form onSubmit={submit} className="grid gap-2">
      <Textarea aria-label="What happened" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Called, wants 40 Diwali boxes by 10 Nov…" />
      <div className="flex items-center justify-between gap-2">
        <div className="w-36">
          <Choice id="log-type" value={type} options={NOTE_TYPES.map((t) => ({ value: t, label: NOTE_LABEL[t] }))} onChange={setType} placeholder="Type" />
        </div>
        <Button type="submit" size="sm" disabled={pending || !note.trim()}>
          Log
        </Button>
      </div>
    </form>
  );
}

// A number becomes a WhatsApp link; an email becomes mailto.
const contactLink = (c: string) => {
  if (c.includes("@")) return `mailto:${c}`;
  const digits = c.replace(/\D/g, "");
  return digits.length >= 8 ? `https://wa.me/${digits}` : null;
};

function EnquiryPage() {
  const data = Route.useLoaderData();
  const [editing, setEditing] = useState(false);
  const [staging, setStaging] = useState(false);
  const [owning, setOwning] = useState(false);
  if (!data) return <DeniedState />;
  const e = data.enquiry;
  if (!e) return <ErrorState error={new Error("not_found")} errorText={errorText} />;
  const link = contactLink(e.contact);

  return (
    <>
      <PageHeader
        title={e.name}
        crumbs={[{ label: "Enquiries", to: "/app/staff/enquiries" }, { label: e.name }]}
        badge={<Badge variant={e.stage === "lost" ? "outline" : "secondary"}>{STAGE_LABEL[e.stage]}</Badge>}
        actions={
          data.canUpdate ? (
            <Button variant="outline" onClick={() => setStaging(true)}>
              Change stage
            </Button>
          ) : null
        }
      />
      <div className="grid gap-4 px-4 pb-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card
          title="Enquiry"
          action={
            data.canUpdate ? (
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                Edit
              </Button>
            ) : null
          }
        >
          <dl>
            <Row label="Contact">{link ? <a href={link} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{e.contact}</a> : e.contact}</Row>
            <Row label="Occasion"><span className="whitespace-pre-wrap">{e.occasion}</span></Row>
            <Row label="Source">{sourceName(data.sources, e.source)}</Row>
            <Row label="Follow up">{e.nextFollowUpAt ? when.format(e.nextFollowUpAt) : null}</Row>
            <Row label="Owner">
              {e.ownerName}
              {data.canUpdate ? (
                <Button size="sm" variant="ghost" className="ml-1" onClick={() => setOwning(true)}>
                  Change
                </Button>
              ) : null}
            </Row>
            {e.notes ? <Row label="Notes"><span className="whitespace-pre-wrap">{e.notes}</span></Row> : null}
          </dl>
        </Card>
        <Card title="Activity">
          {data.canUpdate ? <LogForm id={e.id} /> : null}
          <ol className="grid gap-3">
            {e.activity.map((a) => (
              <li key={a.id} className="grid gap-0.5 border-l-2 pl-3 text-sm">
                <span className="font-medium">{describe(a)}</span>
                {a.note ? <span className="whitespace-pre-wrap">{a.note}</span> : null}
                <span className="text-xs text-muted-foreground">
                  {when.format(a.createdAt)}
                  {a.actorName ? ` · ${a.actorName}` : ""}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
      {editing ? <EnquiryDialog enquiry={e} sources={data.sources} onClose={() => setEditing(false)} /> : null}
      {staging ? <StageDialog enquiry={e} onClose={() => setStaging(false)} /> : null}
      {owning ? <OwnerDialog enquiry={e} staff={data.staff} onClose={() => setOwning(false)} /> : null}
    </>
  );
}
