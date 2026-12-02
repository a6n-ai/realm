"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@foundry/ui/alert-dialog";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { ImageUploader } from "@/components/files/image-uploader";
import { claimWebsiteAction, connectMerchantAction, disconnectMerchantAction, saveMerchantImage, syncMerchantNow } from "./actions";

export function MerchantConnectForm({ accountId, disabled }: { accountId: string; disabled: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState({ accountId, developerEmail: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await connectMerchantAction(values);
          if ("error" in res) {
            setError(res.error);
            return;
          }
          setError(null);
          toast.success("Merchant Center connected");
          router.refresh();
        });
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="merchant-id">Merchant Center account ID</Label>
        <Input id="merchant-id" inputMode="numeric" value={values.accountId} onChange={set("accountId")} placeholder="123456789" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="merchant-email">Developer email</Label>
        <Input id="merchant-email" type="email" value={values.developerEmail} onChange={set("developerEmail")} aria-describedby="merchant-email-help" />
        <p id="merchant-email-help" className="text-muted-foreground text-sm">A person Google contacts about the API. Google may email them an invitation.</p>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="self-start" disabled={disabled || pending || !values.accountId.trim() || !values.developerEmail.trim()}>
        {pending ? "Connecting..." : accountId ? "Reconnect" : "Connect"}
      </Button>
    </form>
  );
}

export function SyncNowButton({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      className="self-start"
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          const res = await syncMerchantNow();
          if ("error" in res) toast.error(res.error);
          else toast.success(`${res.pushed} pushed, ${res.removed} removed`);
          router.refresh();
        })
      }
    >
      {pending ? "Syncing..." : "Sync now"}
    </Button>
  );
}

export function MerchantImage({ mealKey, name, url }: { mealKey: string; name: string; url: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ImageUploader
      prefix="merchant"
      disabled={pending}
      value={url ? { name, fileName: name, filePath: "", isDirectory: false, size: 0, url } : null}
      onChange={(file) =>
        start(async () => {
          const res = await saveMerchantImage(mealKey, file?.url ?? null);
          if ("error" in res) toast.error(res.error);
          router.refresh();
        })
      }
    />
  );
}

export function DisconnectButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Button type="button" variant="outline" className="self-start" onClick={() => setOpen(true)}>
        Disconnect
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Merchant Center?</AlertDialogTitle>
            <AlertDialogDescription>Every product listed from here is removed from Google. Uploaded images are kept.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</AlertDialogClose>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await disconnectMerchantAction();
                  setOpen(false);
                  if ("error" in res) toast.error(res.error);
                  else toast.success("Merchant Center disconnected");
                  router.refresh();
                })
              }
            >
              {pending ? "Removing..." : "Remove and disconnect"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function ClaimWebsiteButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await claimWebsiteAction();
          if ("error" in res) toast.error(res.error);
          else toast.success("Website claimed");
          router.refresh();
        })
      }
    >
      {pending ? "Claiming..." : "Claim website"}
    </Button>
  );
}

export function RefreshStatusButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? "Refreshing..." : "Refresh"}
    </Button>
  );
}
