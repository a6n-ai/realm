"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "@foundry/ui/toast";
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@foundry/ui/alert-dialog";
import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Textarea } from "@foundry/ui/textarea";
import { ImageUploader } from "@/components/files/image-uploader";
import { syncProgress } from "@/lib/google/merchant/sync-progress";
import { GLASS } from "./glass";
import { RETURN_LABEL } from "./store-sections";
import { claimWebsiteAction, clearActivityLog, connectMerchantAction, disconnectMerchantAction, previewStoreSync, saveMerchantDetails, saveMerchantImage, syncMerchantNow, syncStoreNow, type StorePreview } from "./actions";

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

type LogLine = { at: number; text: string };
// A sync that never cleared its marker (the Worker was cut off) must not look like it is running forever.
const STALE_MS = 5 * 60_000;
const isBad = (text: string) => /^(Failed|Stopped|Could not)/.test(text);
type Outcome = { error: string } | { message: string };

/** Sync now (the products) and Sync business info (website, return policy, contact, delivery): one spinner, progress bar and log, polled while either runs. */
export function SyncPanel({ disabled, log, startedAt, timezone }: { disabled: boolean; log: LogLine[]; startedAt: number | null; timezone: string }) {
  const router = useRouter();
  const [lines, setLines] = useState<LogLine[]>(log);
  const [running, setRunning] = useState(startedAt !== null && Date.now() - startedAt < STALE_MS);
  const [what, setWhat] = useState<"products" | "business">("products");
  const [checking, setChecking] = useState(false);
  const [confirm, setConfirm] = useState<StorePreview | null>(null);
  const [, start] = useTransition();
  const box = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!running) return;
    let alive = true;
    const poll = async () => {
      const res = await fetch("/api/google-merchant/sync", { cache: "no-store" }).catch(() => null);
      if (!alive || !res?.ok) return;
      const body = (await res.json()) as { running: boolean; lines: LogLine[] };
      setLines(body.lines);
      // A sync started somewhere else ended: this page only polls, so it also refreshes the numbers.
      if (!body.running && startedAt !== null) {
        setRunning(false);
        router.refresh();
      }
    };
    void poll();
    const id = setInterval(poll, 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [running, startedAt, router]);

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [lines]);

  const run = (kind: "products" | "business", work: () => Promise<Outcome>) => {
    setLines([]);
    setWhat(kind);
    setRunning(true);
    start(async () => {
      const res = await work();
      const last = await fetch("/api/google-merchant/sync", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (last) setLines(last.lines);
      setRunning(false);
      if ("error" in res) toast.error(res.error);
      else toast.success(res.message);
      router.refresh();
    });
  };
  const syncProducts = () =>
    run("products", async () => {
      const res = await syncMerchantNow();
      return "error" in res ? res : { message: `${res.pushed} pushed, ${res.removed} removed` };
    });
  const syncBusiness = () =>
    run("business", async () => {
      const res = await syncStoreNow();
      if ("error" in res) return res;
      return res.failed > 0 ? { error: `${res.sent} of ${res.sent + res.failed} sent. ${res.firstError ?? ""}`.trim() } : { message: `All ${res.sent} parts sent to Merchant Center` };
    });
  // The return policy and delivery replace what Merchant Center holds, so look first and ask when something is there.
  const askBusiness = async () => {
    setChecking(true);
    const preview = await previewStoreSync();
    setChecking(false);
    if ("error" in preview) return void toast.error(preview.error);
    if (preview.returnPolicies.length > 0 || preview.shipping.length > 0) setConfirm(preview);
    else syncBusiness();
  };

  const progress = syncProgress(lines);
  const percent = progress ? Math.round((progress.done / progress.total) * 100) : 0;
  const time = (at: number) => new Date(at).toLocaleTimeString("en-CA", { timeZone: timezone, hour12: false });
  const busy = disabled || running || checking;
  const clear = () =>
    start(async () => {
      const res = await clearActivityLog();
      if ("error" in res) return void toast.error(res.error);
      setLines([]);
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={syncProducts}>
          {running && what === "products" ? (
            <>
              <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Syncing
            </>
          ) : (
            "Sync listings"
          )}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={askBusiness}>
          {running && what === "business" ? (
            <>
              <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Syncing
            </>
          ) : checking ? (
            "Checking"
          ) : (
            "Sync business info"
          )}
        </Button>
      </div>
      {/* The activity console: the glass layer of this card. */}
      <div className={cn("overflow-hidden rounded-2xl", GLASS)}>
        <div className="border-border/60 flex items-center justify-between gap-3 border-b px-4 py-2.5">
          <span className="flex items-center gap-2 text-sm font-medium">
            <span aria-hidden className={cn("size-2 rounded-full", running ? "bg-primary animate-pulse motion-reduce:animate-none" : lines.some((l) => isBad(l.text)) ? "bg-destructive" : lines.length > 0 ? "bg-emerald-500" : "bg-muted-foreground/40")} />
            Activity
            <span className="text-muted-foreground font-normal tabular-nums">{running && progress ? `${progress.done} of ${progress.total} ${what === "business" ? "parts" : "listings"} (${percent}%)` : lines.length > 0 ? `${lines.length} ${lines.length === 1 ? "line" : "lines"}` : ""}</span>
          </span>
          <Button type="button" size="sm" variant="ghost" disabled={running || lines.length === 0} onClick={clear}>
            Clear
          </Button>
        </div>
        {running && progress ? (
          <div role="progressbar" aria-label="Sync progress" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} className="bg-muted/60 h-1 w-full">
            <div className="bg-primary h-full transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${percent}%` }} />
          </div>
        ) : null}
        <ol ref={box} aria-live="polite" aria-label="Sync log" className="text-muted-foreground flex max-h-64 min-h-24 flex-col gap-1 overflow-auto px-4 py-3 font-mono text-xs">
          {lines.length === 0 ? <li className="font-sans">{running ? "Starting..." : "Nothing yet. Run a sync to see what is sent to Google."}</li> : null}
          {lines.map((l, i) => (
            <li key={`${l.at}-${i}`} className={isBad(l.text) ? "text-destructive" : undefined}>
              <span className="tabular-nums opacity-70">{time(l.at)}</span> {l.text}
            </li>
          ))}
        </ol>
      </div>
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace what Merchant Center has?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.returnPolicies.length ? `Return policy now: ${confirm.returnPolicies.map((p) => `${RETURN_LABEL[p.type] ?? p.type}${p.days ? ` (${p.days} days)` : ""}, ${p.uri}`).join("; ")}. ` : ""}
              {confirm?.shipping.length ? `Delivery now: ${confirm.shipping.join(", ")}. ` : ""}
              Syncing replaces these with your saved settings.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
            <Button
              onClick={() => {
                setConfirm(null);
                syncBusiness();
              }}
            >
              Replace and sync
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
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
            <AlertDialogDescription>Every product listed from here is removed from Google. The meal sizes and their photos are not changed.</AlertDialogDescription>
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
        <DialogContent className="grid-cols-[minmax(0,1fr)] text-left whitespace-normal sm:max-w-lg">
          <DialogHeader className="pr-8">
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
