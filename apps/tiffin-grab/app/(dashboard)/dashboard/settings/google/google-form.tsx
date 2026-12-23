"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@foundry/ui/alert-dialog";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { AdminNotice } from "@/components/ds/admin-notice";
import { keyUpload, MAX_KEY_FILE_BYTES } from "@/lib/google/upload";
import { removeGoogleKey, saveGoogleKey, testGoogleConnection } from "./actions";

export function GoogleKeyForm({ hasKey, disabled }: { hasKey: boolean; disabled: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  // The file goes straight to the action: the key is never read here, put on screen or kept in state.
  const upload = (file: File) =>
    start(async () => {
      if (file.size > MAX_KEY_FILE_BYTES) {
        setError("That file is too large to be a service account key");
        return;
      }
      const res = await saveGoogleKey(keyUpload(file));
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setError(null);
      toast.success("Google key saved");
      router.refresh();
    });

  const remove = () =>
    start(async () => {
      const res = await removeGoogleKey();
      setConfirming(false);
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      toast.success("Google key removed");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="google-key">{hasKey ? "Replace the key file" : "Service account key file"}</Label>
        <Input
          id="google-key"
          type="file"
          accept="application/json,.json"
          disabled={pending || disabled}
          aria-describedby="google-key-help"
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Cleared so picking the same file again uploads it again.
            e.target.value = "";
            if (file) upload(file);
          }}
        />
        <p id="google-key-help" className="text-muted-foreground text-sm">The JSON file from Google Cloud. The private key is stored encrypted.</p>
      </div>

      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}

      {hasKey ? (
        <Button type="button" variant="outline" className="self-start" disabled={pending} onClick={() => setConfirming(true)}>
          Remove key
        </Button>
      ) : null}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the Google key?</AlertDialogTitle>
            <AlertDialogDescription>Google features stop until you upload a key again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</AlertDialogClose>
            <Button variant="destructive" disabled={pending} onClick={remove}>
              {pending ? "Removing..." : "Remove key"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function TestGoogleConnection({ ready }: { ready: boolean }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ error?: string } | null>(null);

  return (
    <div className="flex flex-col items-start gap-3">
      <Button
        type="button"
        variant="outline"
        disabled={!ready || pending}
        onClick={() =>
          start(async () => {
            const res = await testGoogleConnection();
            setResult("error" in res ? { error: res.error } : {});
          })
        }
      >
        {pending ? "Testing..." : "Test connection"}
      </Button>
      {result?.error ? (
        <AdminNotice tone="danger" title="The test failed">
          {result.error}
        </AdminNotice>
      ) : result ? (
        <AdminNotice tone="success" title="Google accepted the key">
          This does not check API access or roles.
        </AdminNotice>
      ) : null}
    </div>
  );
}
