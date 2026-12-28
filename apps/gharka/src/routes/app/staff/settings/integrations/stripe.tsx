import { ValidationError } from "@foundry/commons/errors";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { DeniedState } from "@foundry/ui/admin/error-state";
import { Input } from "@foundry/ui/admin/input";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { showError, toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { dateTime } from "../../../../../components/payments/format";
import { IntegrationError } from "../../../../../components/payments/integration-error";
import { SettingSwitch } from "../../../../../components/payments/setting-switch";
import { errorText } from "../../../../../lib/error-copy";
import { connectStripeFn, disconnectStripeFn, setCardApprovalFn, stripeSettingsFn } from "../../../../../lib/payments/payments.fns";

export const Route = createFileRoute("/app/staff/settings/integrations/stripe")({
  loader: () => stripeSettingsFn(),
  pendingComponent: () => <PageLoading layout="form" />,
  errorComponent: IntegrationError,
  component: StripePage,
});

type Settings = NonNullable<Awaited<ReturnType<typeof stripeSettingsFn>>>;

function StripePage() {
  const s = Route.useLoaderData();
  if (!s) return <DeniedState />;
  return (
    <>
      <StatusCard s={s} />
      {s.connected ? null : <KeysCard s={s} />}
      <SettingsCard title="Checkout" description="What happens after a customer pays by card.">
        <SettingSwitch
          title="Approve card orders"
          description="Off: an order starts by itself once it is fully paid by card. On: it waits under Orders → To approve, like cash on delivery."
          checked={s.cardNeedsApproval}
          save={(enabled) => setCardApprovalFn({ data: { enabled } })}
          saved={(on) => (on ? "Paid card orders wait for approval" : "Paid card orders start by themselves")}
        />
      </SettingsCard>
      {s.connected ? <KeysCard s={s} /> : null}
    </>
  );
}

function StatusCard({ s }: { s: Settings }) {
  const rows = [
    ["Account", s.accountId, true],
    ["Connected", s.connectedAt ? dateTime.format(s.connectedAt) : null, false],
    ["Last event from Stripe", s.connected ? (s.lastEventAt ? dateTime.format(s.lastEventAt) : "None yet") : null, false],
    ["Webhook", s.webhookUrl, true],
  ] as const;
  return (
    <SettingsCard title="Status" description="Card payments in AED. Customers pay on the website, or staff send a payment link from an order.">
      <div className="grid gap-4 text-sm">
        <div>{s.connected ? <Badge variant="success">{s.livemode ? "Connected · Live" : "Connected · Test"}</Badge> : <Badge variant="outline">Not connected</Badge>}</div>
        <dl className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
          {rows.map(([term, value, mono]) =>
            value ? (
              <div key={term} className="contents">
                <dt className="text-muted-foreground max-sm:-mb-2">{term}</dt>
                <dd className={mono ? "font-mono text-xs leading-5 break-all" : ""}>{value}</dd>
              </div>
            ) : null,
          )}
        </dl>
      </div>
    </SettingsCard>
  );
}

function KeysCard({ s }: { s: Settings }) {
  const router = useRouter();
  const formId = useId();
  const [secretKey, setSecret] = useState("");
  const [publishableKey, setPublishable] = useState("");
  const [pending, setPending] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const editing = !s.connected || replacing;

  function close() {
    setReplacing(false);
    setSecret("");
    setPublishable("");
  }

  async function connect(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      const res = await connectStripeFn({ data: { secretKey, publishableKey } });
      if (!res.ok) return showError("message" in res && res.message ? res.message : errorText(new Error(res.code)));
      toast.success(res.livemode ? "Stripe connected (live)" : "Stripe connected (test mode)");
      close();
      await router.invalidate();
    } catch (err) {
      showError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <SettingsCard
        title={s.connected ? "API keys" : "Connect Stripe"}
        description="Keys are encrypted before they are saved, and never shown again."
        footer={editing ? "Use a restricted key (rk_…) with write access to Checkout Sessions, PaymentIntents, Refunds and Webhook Endpoints." : undefined}
        action={
          editing ? (
            <div className="flex gap-2">
              {s.connected ? (
                <Button variant="outline" disabled={pending} onClick={close}>
                  Cancel
                </Button>
              ) : null}
              <Button type="submit" form={formId} disabled={pending || !s.encryptionReady || !secretKey || !publishableKey}>
                {s.connected ? "Replace keys" : "Connect Stripe"}
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setReplacing(true)}>
                Replace keys
              </Button>
              <Button variant="outline" onClick={() => setDisconnecting(true)}>
                Disconnect
              </Button>
            </div>
          )
        }
      >
        {editing ? (
          <div className="grid gap-4">
            {s.encryptionReady ? null : (
              <p className="text-sm text-destructive">The server has no INTEGRATIONS_ENCRYPTION_KEY, so Stripe keys cannot be stored. An owner sets GHARKA_INTEGRATIONS_ENCRYPTION_KEY in the Secrets Store.</p>
            )}
            <form id={formId} onSubmit={connect} className="grid max-w-md gap-4" autoComplete="off">
              <Field id="stripe-secret" label="Secret or restricted key">
                <Input id="stripe-secret" type="password" placeholder="rk_live_…" value={secretKey} onChange={(e) => setSecret(e.target.value)} />
              </Field>
              <Field id="stripe-publishable" label="Publishable key">
                <Input id="stripe-publishable" placeholder="pk_live_…" value={publishableKey} onChange={(e) => setPublishable(e.target.value)} />
              </Field>
            </form>
          </div>
        ) : (
          <p className="font-mono text-xs">{s.keyHint ?? "Key saved"}</p>
        )}
      </SettingsCard>
      <ConfirmDialog
        open={disconnecting}
        onOpenChange={setDisconnecting}
        title="Disconnect Stripe?"
        description="Staff can no longer send card payment links. Payments already taken stay recorded. Stripe refuses while a payment link is still open."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          const res = await disconnectStripeFn();
          // Thrown so the dialog stays open and shows why (e.g. a payment link is still open).
          if (!res.ok) throw new ValidationError("message" in res && res.message ? res.message : errorText(new Error(res.code)));
          toast.success("Stripe disconnected");
          await router.invalidate();
        }}
      />
    </>
  );
}
