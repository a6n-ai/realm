"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@foundry/ui/alert-dialog";
import { Button } from "@foundry/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Textarea } from "@foundry/ui/textarea";
import { ImageUploader } from "@/components/files/image-uploader";
import { claimWebsiteAction, connectMerchantAction, disconnectMerchantAction, saveMerchantDetails, saveMerchantImage, syncMerchantNow } from "./actions";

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

export function MerchantImage({ mealKey, name, url, compact = false }: { mealKey: string; name: string; url: string | null; compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ImageUploader
      prefix="merchant"
      compact={compact}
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

export type ListingValues = { title: string; description: string; link: string; brand: string; productType: string; googleCategory: string };
const FIELDS: { key: keyof ListingValues; label: string; help?: string; long?: boolean }[] = [
  { key: "title", label: "Title", help: "Up to 150 characters." },
  { key: "description", label: "Description", help: "Up to 5000 characters.", long: true },
  { key: "link", label: "Page the listing opens", help: "A page on this site that shows the same price." },
  { key: "brand", label: "Brand" },
  { key: "productType", label: "Product type", help: "Your own category, for example Veg lunch." },
  { key: "googleCategory", label: "Google category", help: "Google's product category number. 5814 is Prepared foods." },
];
/** One listing's attributes, in a dialog. Blank keeps the default shown in the field; price, delivery and availability are not editable. */
export function MerchantDetails({ mealKey, name, defaults, saved }: { mealKey: string; name: string; defaults: ListingValues; saved: Partial<ListingValues> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<ListingValues>({ title: "", description: "", link: "", brand: "", productType: "", googleCategory: "", ...saved });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = Object.values(saved).some(Boolean);
  const save = (next: ListingValues, done: string) =>
    start(async () => {
      const res = await saveMerchantDetails(mealKey, next);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setError(null);
      setValues(next);
      setOpen(false);
      toast.success(done);
      router.refresh();
    });
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        {changed ? "Edit (changed)" : "Edit"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Listing details</DialogTitle>
            <DialogDescription>{name}. A blank field keeps the default shown in it. Applies at the next sync.</DialogDescription>
          </DialogHeader>
          <form
            id={`${mealKey}-details`}
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save(values, "Saved. Applies at the next sync.");
            }}
          >
            {FIELDS.map((f) => {
              const id = `${mealKey}-${f.key}`;
              const set = (v: string) => setValues((cur) => ({ ...cur, [f.key]: v }));
              return (
                <div key={f.key} className="flex flex-col gap-2">
                  <Label htmlFor={id}>{f.label}</Label>
                  {f.long ? (
                    <Textarea id={id} rows={4} value={values[f.key]} placeholder={defaults[f.key]} onChange={(e) => set(e.target.value)} />
                  ) : (
                    <Input id={id} value={values[f.key]} placeholder={defaults[f.key]} onChange={(e) => set(e.target.value)} />
                  )}
                  {f.help ? <p className="text-muted-foreground text-xs">{f.help}</p> : null}
                </div>
              );
            })}
            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
          </form>
          <DialogFooter>
            {changed ? (
              <Button type="button" variant="outline" disabled={pending} onClick={() => save({ title: "", description: "", link: "", brand: "", productType: "", googleCategory: "" }, "Back to the defaults.")}>
                Use defaults
              </Button>
            ) : null}
            <Button type="submit" form={`${mealKey}-details`} disabled={pending}>
              {pending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
