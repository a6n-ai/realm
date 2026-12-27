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
import { IntegrationError } from "../../../../../components/payments/integration-error";
import { caravanSettingsFn, connectCaravanFn, disconnectCaravanFn } from "../../../../../lib/caravan/caravan.fns";
import { errorText } from "../../../../../lib/error-copy";

export const Route = createFileRoute("/app/staff/settings/integrations/caravan")({
  loader: () => caravanSettingsFn(),
  pendingComponent: () => <PageLoading layout="form" rows={1} />,
  errorComponent: IntegrationError,
  component: CaravanPage,
});

function CaravanPage() {
  const s = Route.useLoaderData();
  const router = useRouter();
  const formId = useId();
  const [apiKey, setApiKey] = useState("");
  const [pending, setPending] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  if (!s) return <DeniedState />;

  async function connect(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      const res = await connectCaravanFn({ data: { apiKey } });
      if (!res.ok) return showError("message" in res && res.message ? res.message : errorText(new Error(res.code)));
      setApiKey("");
      toast.success("Caravan connected");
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
        title={s.connected ? "Connection" : "Connect Caravan"}
        description="Caravan finds where each address is. It gets the address, date and delivery time of a stop, never a name or phone number."
        footer={s.connected ? "To change the key, disconnect first." : "Create a key in Caravan under Connected apps. It is encrypted before it is saved, and never shown again."}
        action={
          s.connected ? (
            <Button variant="secondary" onClick={() => setDisconnecting(true)}>
              Disconnect
            </Button>
          ) : (
            <Button type="submit" form={formId} disabled={pending || !s.hasEncryptionKey || !apiKey.trim()}>
              Connect Caravan
            </Button>
          )
        }
      >
        {s.connected ? (
          <Badge variant="success">Connected</Badge>
        ) : (
          <form id={formId} onSubmit={connect} className="grid max-w-md gap-4" autoComplete="off">
            {s.hasEncryptionKey ? null : <p className="text-sm text-destructive">The server has no valid INTEGRATIONS_ENCRYPTION_KEY, so the key cannot be stored.</p>}
            {s.hasKey && !s.keyReadable ? <p className="text-sm text-destructive">The saved key can no longer be read. Paste it again.</p> : null}
            <Field id="caravan-key" label="API key">
              <Input id="caravan-key" type="password" placeholder="ck_…" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
            </Field>
          </form>
        )}
      </SettingsCard>
      <ConfirmDialog
        open={disconnecting}
        onOpenChange={setDisconnecting}
        title="Disconnect Caravan?"
        description="The delivery map shows no pins until a key is added again."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          const res = await disconnectCaravanFn();
          if (!res.ok) throw new ValidationError(errorText(new Error(res.code)));
          toast.success("Caravan disconnected");
          await router.invalidate();
        }}
      />
    </>
  );
}
