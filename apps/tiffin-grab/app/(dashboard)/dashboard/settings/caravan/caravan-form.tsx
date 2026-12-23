"use client";

import type { CaravanStatus } from "@foundry/caravan";
import { useState, useTransition } from "react";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { toast } from "@foundry/ui/toast";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import type { ActionResult } from "@/lib/actions/action-result";
import { useRouter } from "@/lib/web/navigation";
import { connectCaravanAction, disconnectCaravanAction } from "./actions";

export function CaravanForm({ status }: { status: CaravanStatus }) {
  const router = useRouter();
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (action: () => Promise<ActionResult>, done: string) =>
    start(async () => {
      const res = await action();
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setError(null);
      setApiKey("");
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
      <div>
        {status.connected ? (
          <Badge variant="success-light">Connected</Badge>
        ) : status.hasKey && !status.keyReadable ? (
          <Badge variant="destructive-light">Key not readable</Badge>
        ) : (
          <Badge variant="secondary">Not connected</Badge>
        )}
      </div>
      {!status.hasEncryptionKey ? (
        <Alert variant="warning">
          <AlertDescription>Set INTEGRATIONS_ENCRYPTION_KEY on the server before saving a key.</AlertDescription>
        </Alert>
      ) : null}
      <Field>
        <FieldLabel htmlFor="caravan-key">API key</FieldLabel>
        <Input id="caravan-key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
        <FieldDescription>Create it in Caravan under API keys. It is stored encrypted and never shown again.</FieldDescription>
      </Field>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || !apiKey.trim()}>
          {pending ? "Working…" : "Save"}
        </Button>
        {status.hasKey ? (
          <Button type="button" variant="outline" disabled={pending} onClick={() => run(disconnectCaravanAction, "Caravan disconnected")}>
            Disconnect
          </Button>
        ) : null}
      </div>
    </form>
  );
}
