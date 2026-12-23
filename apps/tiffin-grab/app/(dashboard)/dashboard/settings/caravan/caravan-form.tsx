"use client";

import type { CaravanStatus } from "@foundry/caravan";
import { useState, useTransition } from "react";
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@foundry/ui/alert-dialog";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { toast } from "@foundry/ui/toast";
import { AdminNotice } from "@/components/ds/admin-notice";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import type { ActionResult } from "@/lib/actions/action-result";
import Link from "@/lib/web/link";
import { useRouter } from "@/lib/web/navigation";
import { connectCaravanAction, disconnectCaravanAction } from "./actions";

export function CaravanForm({ status }: { status: CaravanStatus }) {
  const router = useRouter();
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [replacing, setReplacing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const showKeyField = !status.connected || replacing;

  const run = (action: () => Promise<ActionResult>, done: string) =>
    start(async () => {
      const res = await action();
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setError(null);
      setApiKey("");
      setReplacing(false);
      setConfirming(false);
      toast.success(done);
      router.refresh();
    });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => connectCaravanAction(apiKey), status.installed ? "Caravan connected" : "Key saved. Install Caravan to use it.");
      }}
    >
      {status.connected ? (
        <AdminNotice tone="success" title="Connected to Caravan" action={<Button size="sm" render={<Link href="/dashboard/dispatch" />}>Go to Dispatch</Button>}>
          Open a delivery day in Dispatch and send it to your drivers.
        </AdminNotice>
      ) : (
        <div>
          {status.hasKey && !status.keyReadable ? <Badge variant="destructive-light">Key not readable</Badge> : <Badge variant="secondary">Not connected</Badge>}
        </div>
      )}
      {!status.hasEncryptionKey ? (
        <Alert variant="warning">
          <AlertDescription>Set INTEGRATIONS_ENCRYPTION_KEY on the server before saving a key.</AlertDescription>
        </Alert>
      ) : null}
      {showKeyField ? (
        <Field>
          <FieldLabel htmlFor="caravan-key">API key</FieldLabel>
          <Input id="caravan-key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          <FieldDescription>Create it in Caravan under API keys. It is stored encrypted and never shown again.</FieldDescription>
        </Field>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {showKeyField ? (
          <Button type="submit" disabled={pending || !apiKey.trim()}>
            {pending ? "Working…" : "Save"}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" render={<a href="https://caravan.a6n.ai" target="_blank" rel="noopener noreferrer" />}>
              Open Caravan
            </Button>
            <Button type="button" variant="outline" onClick={() => setReplacing(true)}>
              Replace key
            </Button>
          </>
        )}
        {replacing ? (
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setReplacing(false);
              setApiKey("");
              setError(null);
            }}
          >
            Cancel
          </Button>
        ) : null}
        {status.hasKey && !replacing ? (
          <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirming(true)}>
            Disconnect
          </Button>
        ) : null}
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Caravan?</AlertDialogTitle>
            <AlertDialogDescription>Days can no longer be sent to drivers until you add a key again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</AlertDialogClose>
            <Button type="button" variant="destructive" disabled={pending} onClick={() => run(disconnectCaravanAction, "Caravan disconnected")}>
              {pending ? "Working…" : "Disconnect"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
