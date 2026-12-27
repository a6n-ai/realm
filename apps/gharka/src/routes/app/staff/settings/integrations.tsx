import { ValidationError } from "@foundry/commons/errors";
import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Input } from "@foundry/ui/admin/input";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { dateTime } from "../../../../components/payments/format";
import { errorText } from "../../../../lib/error-copy";
import { runAction } from "@foundry/ui/admin/run-action";
import { connectStripeFn, disconnectStripeFn, setCardApprovalFn, setCodFn, stripeSettingsFn } from "../../../../lib/payments/payments.fns";

export const Route = createFileRoute("/app/staff/settings/integrations")({
  loader: () => stripeSettingsFn(),
  pendingComponent: () => <PageLoading layout="cards" />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: IntegrationsPage,
});

function IntegrationsPage() {
  const s = Route.useLoaderData();
  const router = useRouter();
  const formId = useId();
  const [secretKey, setSecret] = useState("");
  const [publishableKey, setPublishable] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  if (!s) return <DeniedState />;

  async function connect(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await connectStripeFn({ data: { secretKey, publishableKey } });
      if (!res.ok) return setError("message" in res && res.message ? res.message : errorText(new Error(res.code)));
      toast.success(res.livemode ? "Stripe connected (live)" : "Stripe connected (test mode)");
      setSecret("");
      setPublishable("");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  const status = s.connected ? <Badge variant="secondary">{s.livemode ? "Connected · Live" : "Connected · Test"}</Badge> : <Badge variant="outline">Not connected</Badge>;

  return (
    <>
      <SettingsCard
        title="Cash on delivery"
        description="Customers can order on the website and pay in cash. Each order waits under Orders → To approve."
        action={
          <Button variant="outline" onClick={() => void runAction(() => setCodFn({ data: { enabled: !s.cod } }), s.cod ? "Cash on delivery is off" : "Cash on delivery is on", () => router.invalidate(), errorText)}>
            {s.cod ? "Turn off" : "Turn on"}
          </Button>
        }
      >
        <div className="flex items-center gap-2 text-sm">{s.cod ? <Badge variant="secondary">On</Badge> : <Badge variant="outline">Off</Badge>}</div>
      </SettingsCard>
      <SettingsCard
        title="Approve card orders"
        description="Off: an order starts by itself once it is fully paid by card. On: it waits under Orders → To approve, like cash on delivery."
        action={
          <Button variant="outline" onClick={() => void runAction(() => setCardApprovalFn({ data: { enabled: !s.cardNeedsApproval } }), s.cardNeedsApproval ? "Paid card orders start by themselves" : "Paid card orders wait for approval", () => router.invalidate(), errorText)}>
            {s.cardNeedsApproval ? "Turn off" : "Turn on"}
          </Button>
        }
      >
        <div className="flex items-center gap-2 text-sm">{s.cardNeedsApproval ? <Badge variant="secondary">On</Badge> : <Badge variant="outline">Off</Badge>}</div>
      </SettingsCard>
      <SettingsCard
        title="Stripe"
        description="Card payments in AED. Staff send a Stripe payment link from an order, and the order is marked paid when Stripe confirms."
        footer={
          s.connected
            ? `Key ${s.keyHint ?? ""} · connected ${s.connectedAt ? dateTime.format(s.connectedAt) : ""}${s.lastEventAt ? ` · last event ${dateTime.format(s.lastEventAt)}` : ""}`
            : "Use a restricted key (rk_…) with write access to Checkout Sessions, PaymentIntents, Refunds and Webhook Endpoints."
        }
        action={
          s.connected ? (
            <Button variant="outline" onClick={() => setDisconnecting(true)}>
              Disconnect
            </Button>
          ) : (
            <Button type="submit" form={formId} disabled={pending || !s.encryptionReady || !secretKey || !publishableKey}>
              Connect Stripe
            </Button>
          )
        }
      >
        <div className="grid gap-4">
          <div className="flex items-center gap-2 text-sm">
            {status}
            {s.accountId ? <span className="font-mono text-xs text-muted-foreground">{s.accountId}</span> : null}
          </div>
          {!s.encryptionReady ? (
            <p className="text-sm text-destructive">The server has no INTEGRATIONS_ENCRYPTION_KEY, so Stripe keys cannot be stored. An owner sets GHARKA_INTEGRATIONS_ENCRYPTION_KEY in the Secrets Store.</p>
          ) : null}
          {s.connected ? null : (
            <form id={formId} onSubmit={connect} className="grid max-w-md gap-4" autoComplete="off">
              <Field id="stripe-secret" label="Secret or restricted key">
                <Input id="stripe-secret" type="password" placeholder="rk_live_…" value={secretKey} onChange={(e) => setSecret(e.target.value)} />
              </Field>
              <Field id="stripe-publishable" label="Publishable key">
                <Input id="stripe-publishable" placeholder="pk_live_…" value={publishableKey} onChange={(e) => setPublishable(e.target.value)} />
              </Field>
              <FormError error={error} />
            </form>
          )}
          <p className="text-xs text-muted-foreground">
            Connecting registers this webhook with Stripe: <span className="font-mono">{s.webhookUrl}</span>
          </p>
        </div>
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
