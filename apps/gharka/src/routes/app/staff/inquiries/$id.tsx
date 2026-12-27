import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { runAction } from "@foundry/ui/admin/run-action";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import { Choice } from "../../../../components/customers/forms";
import { InquiryDialog, LOST_LABEL, STAGE_LABEL, StageDialog } from "../../../../components/inquiries/forms";
import { NewOrderDialog } from "../../../../components/orders/new-order";
import { shortDate } from "../../../../components/orders/format";
import { EstimateButton } from "../../../../components/estimate/estimate-dialog";
import { PageHeader } from "../../../../components/shell/page-header";
import { whatsAppUrl } from "../../../../lib/customers/phone";
import { errorText } from "../../../../lib/error-copy";
import { addNoteFn, inquiryCustomerFn, inquiryFn } from "../../../../lib/inquiries/inquiries.fns";
import { NOTE_TYPES } from "../../../../lib/inquiries/schemas";
import type { InquiryActivityRow } from "../../../../lib/inquiries/service";
import { sourceName } from "../../../../lib/lead-sources/schemas";

export const Route = createFileRoute("/app/staff/inquiries/$id")({
  loader: ({ params }) => inquiryFn({ data: { id: params.id } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Inquiry" crumbs={[{ label: "Inquiries", to: "/app/staff/inquiries" }, { label: "Inquiry" }]} />
      <PageLoading layout="detail" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: InquiryPage,
});

const NOTE_LABEL = { note: "Note", call: "Call", whatsapp: "WhatsApp", email: "Email" } as const;
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dubai" });

function describe(a: InquiryActivityRow): string {
  switch (a.type) {
    case "created":
      return "Lead added";
    case "reinquiry":
      return "Got in touch again";
    case "stage_change": {
      const to = STAGE_LABEL[a.data?.to as keyof typeof STAGE_LABEL] ?? String(a.data?.to);
      const why = a.data?.reason ? ` · ${LOST_LABEL[a.data.reason as keyof typeof LOST_LABEL] ?? a.data.reason}` : "";
      const follow = a.data?.followUp ? ` · follow up ${shortDate(String(a.data.followUp))}` : "";
      return `Moved to ${to}${why}${follow}`;
    }
    case "customer_created":
      return "Customer created from this lead";
    case "customer_linked":
      return "Linked to an existing customer";
    case "converted":
      return "Converted: order created";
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
      <Textarea aria-label="What happened" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Called, wants Balanced Medium from Monday…" />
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

function InquiryPage() {
  const data = Route.useLoaderData();
  const goTo = useNavigate();
  const [editing, setEditing] = useState(false);
  const [staging, setStaging] = useState(false);
  const [converting, setConverting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <DeniedState />;
  const i = data.inquiry;
  if (!i) return <ErrorState error={new Error("not_found")} errorText={errorText} />;
  const title = i.name ?? i.phone ?? "Lead";
  const closed = i.stage === "converted";

  // Convert: find or make the customer, then the order form (which marks the lead converted).
  async function convert() {
    setBusy(true);
    try {
      const res = await inquiryCustomerFn({ data: { id: i!.id } });
      if (!res.ok) toast.error(errorText(new Error(res.code)));
      else setConverting(res.id);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={title}
        crumbs={[{ label: "Inquiries", to: "/app/staff/inquiries" }, { label: title }]}
        badge={<Badge variant={i.stage === "lost" ? "outline" : "secondary"}>{STAGE_LABEL[i.stage]}</Badge>}
        actions={
          <div className="flex flex-wrap gap-2">
            <EstimateButton name={i.name} initial={{ plan: i.planInterest ?? undefined, portion: i.tierInterest ?? undefined }} />
            {data.canUpdate && !closed ? (
              <Button variant="outline" onClick={() => setStaging(true)}>
                Change stage
              </Button>
            ) : null}
            {data.canUpdate && data.canConvert && !closed ? (
              <Button disabled={busy} onClick={() => void convert()}>
                Convert to order
              </Button>
            ) : null}
          </div>
        }
      />
      <div className="grid gap-4 px-4 pb-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <Card
            title="Lead"
            action={
              data.canUpdate ? (
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  Edit
                </Button>
              ) : null
            }
          >
            <dl>
              <Row label="Phone">{i.phone ? <a href={`tel:${i.phone}`} className="font-mono">{i.phone}</a> : null}</Row>
              <Row label="WhatsApp">{i.phone ? <a href={whatsAppUrl(i.phone)} target="_blank" rel="noreferrer">Open chat</a> : null}</Row>
              <Row label="Email">{i.email}</Row>
              <Row label="Source">{sourceName(data.sources, i.source)}</Row>
              <Row label="Interested in">{[i.planName, i.tierInterestName, i.daysInterest ? `${i.daysInterest} days` : null].filter(Boolean).join(", ")}</Row>
              <Row label="Wants to start">{i.preferredStart ? shortDate(i.preferredStart) : null}</Row>
              <Row label="Follow up">{i.nextFollowUpAt ? when.format(i.nextFollowUpAt) : null}</Row>
              {i.lostReason ? <Row label="Lost because">{LOST_LABEL[i.lostReason as keyof typeof LOST_LABEL] ?? i.lostReason}</Row> : null}
              <Row label="Owner">{i.ownerName}</Row>
              {i.customerId ? (
                <Row label="Customer">
                  <ConsoleLink to={`/app/staff/customers/${i.customerId}`} className="underline-offset-4 hover:underline">
                    Open customer
                  </ConsoleLink>
                </Row>
              ) : null}
              {i.orderId ? (
                <Row label="Order">
                  <ConsoleLink to={`/app/staff/orders/${i.orderId}`} className="underline-offset-4 hover:underline">
                    Open order
                  </ConsoleLink>
                </Row>
              ) : null}
              {i.notes ? <Row label="Notes">{i.notes}</Row> : null}
            </dl>
          </Card>
        </div>
        <Card title="Activity">
          {data.canUpdate ? <LogForm id={i.id} /> : null}
          <ol className="grid gap-3">
            {i.activity.map((a) => (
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
      {editing ? <InquiryDialog inquiry={i} plans={data.plans} sources={data.sources} onClose={() => setEditing(false)} /> : null}
      {staging ? <StageDialog inquiry={i} onClose={() => setStaging(false)} /> : null}
      {converting ? (
        <NewOrderDialog
          customerId={converting}
          inquiryId={i.id}
          prefill={{ planKey: i.planInterest, tier: i.tierInterest, start: i.preferredStart }}
          onClose={() => setConverting(null)}
          onCreated={(id) => void goTo({ to: "/app/staff/orders/$id", params: { id } })}
        />
      ) : null}
    </>
  );
}
