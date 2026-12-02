"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@foundry/ui/alert-dialog";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import type { StoreSaved, StoreValues } from "@/lib/google/merchant/store-settings";
import { previewStoreArea, pushShippingNow, pushStoreArea, saveStoreSettings, type StorePreview } from "./actions";

type Area = "website" | "returnPolicy" | "businessInfo" | "shipping";
type Key = keyof StoreValues;
type Field = { key: Key; label: string; help?: string };

const RETURN_LABEL: Record<string, string> = {
  NO_RETURNS: "No returns",
  NUMBER_OF_DAYS_AFTER_DELIVERY: "Returns within some days of delivery",
  LIFETIME_RETURNS: "Returns at any time",
};

const SECTIONS: { area: Area; title: string; help: string; fields: Field[]; push: string }[] = [
  {
    area: "website",
    title: "Website",
    help: "The address Merchant Center holds for your store. Changing it means claiming the new address again.",
    fields: [{ key: "homepageUri", label: "Website" }],
    push: "Update website",
  },
  {
    area: "returnPolicy",
    title: "Return policy",
    help: "Food is perishable, so the default is no returns. This is Canada's default return policy in Merchant Center.",
    fields: [
      { key: "returnType", label: "Returns" },
      { key: "returnDays", label: "Days to return", help: "Only for returns within some days." },
      { key: "returnUri", label: "Return policy page" },
    ],
    push: "Push return policy",
  },
  {
    area: "businessInfo",
    title: "Customer service and address",
    help: "Shown to shoppers. Leave the address empty to keep the one Merchant Center has.",
    fields: [
      { key: "serviceEmail", label: "Customer service email" },
      { key: "serviceUri", label: "Customer service page" },
      { key: "addressLines", label: "Street address" },
      { key: "locality", label: "City" },
      { key: "administrativeArea", label: "Province", help: "Two letters, for example ON." },
      { key: "postalCode", label: "Postal code" },
    ],
    push: "Push business info",
  },
  {
    area: "shipping",
    title: "Delivery (shipping)",
    help: "One flat-rate delivery service for Canada. Pushing replaces every shipping service in Merchant Center.",
    fields: [
      { key: "shippingName", label: "Service name" },
      { key: "shippingPrice", label: "Delivery price", help: "Charged on every product that has no price of its own." },
      { key: "handlingDays", label: "Days to prepare", help: "0 means made and sent the same day." },
      { key: "transitMinDays", label: "Fewest days to deliver" },
      { key: "transitMaxDays", label: "Most days to deliver" },
    ],
    push: "Review and push shipping",
  },
];

type Confirm = { area: "returnPolicy" | "shipping"; preview: StorePreview };

export function MerchantStoreForm({ saved, defaults, pushedAt, canPush, timezone }: { saved: StoreSaved; defaults: StoreValues; pushedAt: Record<string, number>; canPush: boolean; timezone: string }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({ ...saved });
  const [error, setError] = useState<{ area: Area | "save"; message: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [pending, start] = useTransition();
  const set = (key: Key, v: string) => setValues((cur) => ({ ...cur, [key]: v }));
  const fail = (area: Area | "save", message: string) => setError({ area, message });
  const finish = (message: string) => {
    setError(null);
    setConfirm(null);
    toast.success(message);
    router.refresh();
  };

  const save = () =>
    start(async () => {
      const res = await saveStoreSettings(values);
      if ("error" in res) return fail("save", res.error);
      finish("Saved. Nothing was sent to Google.");
    });

  const push = (area: Area) =>
    start(async () => {
      if (area === "returnPolicy" || area === "shipping") {
        const res = await previewStoreArea(area, values);
        if ("error" in res) return fail(area, res.error);
        const empty = res.kind === "returnPolicy" ? res.policies.length === 0 : res.services.length === 0;
        if (!empty) return setConfirm({ area, preview: res });
        return send(area, res);
      }
      const res = await pushStoreArea(area, values);
      if ("error" in res) return fail(area, res.error);
      finish("Sent to Merchant Center.");
    });

  const send = async (area: "returnPolicy" | "shipping", preview: StorePreview) => {
    const res = area === "shipping" && preview.kind === "shipping" ? await pushShippingNow(values, preview.etag) : await pushStoreArea("returnPolicy", values);
    if ("error" in res) return fail(area, res.error);
    finish("Sent to Merchant Center.");
  };

  const input = (f: Field) => {
    const id = `store-${f.key}`;
    if (f.key === "returnType") {
      const current = values.returnType || defaults.returnType;
      return (
        <Select value={current} onValueChange={(v) => set("returnType", String(v))}>
          <SelectTrigger id={id} aria-label={f.label}>
            <SelectValue>{RETURN_LABEL[current]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Object.entries(RETURN_LABEL).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    return <Input id={id} value={values[f.key] ?? ""} placeholder={defaults[f.key]} onChange={(e) => set(f.key, e.target.value)} />;
  };

  return (
    <div className="flex flex-col gap-6">
      {SECTIONS.map((s) => (
        <section key={s.area} className="border-border flex flex-col gap-4 border-t pt-6 first:border-t-0 first:pt-0">
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">{s.title}</h3>
            <p className="text-muted-foreground text-sm">{s.help}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {s.fields.map((f) => (
              <div key={f.key} className="flex flex-col gap-2">
                <Label htmlFor={`store-${f.key}`}>{f.label}</Label>
                {input(f)}
                {f.help ? <p className="text-muted-foreground text-xs">{f.help}</p> : null}
              </div>
            ))}
          </div>
          {error?.area === s.area ? (
            <p role="alert" className="text-destructive text-sm">
              {error.message}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" variant="outline" disabled={!canPush || pending} onClick={() => push(s.area)}>
              {pending ? "Working..." : s.push}
            </Button>
            <span className="text-muted-foreground text-xs">
              {pushedAt[s.area] ? `Last sent ${new Date(pushedAt[s.area]).toLocaleString("en-CA", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" })}` : "Not sent yet"}
            </span>
          </div>
        </section>
      ))}
      <div className="border-border flex flex-col gap-2 border-t pt-6">
        {error?.area === "save" ? (
          <p role="alert" className="text-destructive text-sm">
            {error.message}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={pending} onClick={save}>
            Save settings
          </Button>
          <span className="text-muted-foreground text-xs">A blank field keeps the default shown in it. Each button saves the form first, then sends that part to Google.</span>
        </div>
        {!canPush ? <p className="text-muted-foreground text-xs">Sending needs Google connected and the live site.</p> : null}
      </div>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.area === "shipping" ? "Replace the shipping settings?" : "Replace the return policy?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.preview.kind === "shipping"
                ? `Merchant Center has ${confirm.preview.services.length} shipping ${confirm.preview.services.length === 1 ? "service" : "services"}: ${confirm.preview.services.join(", ")}. Sending replaces all of them with the one above.`
                : confirm?.preview.kind === "returnPolicy"
                  ? `Merchant Center has this return policy for Canada: ${confirm.preview.policies.map((p) => `${RETURN_LABEL[p.type] ?? p.type}${p.days ? ` (${p.days} days)` : ""}, ${p.uri}`).join("; ")}. Sending replaces it.`
                  : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</AlertDialogClose>
            <Button disabled={pending} onClick={() => confirm && start(() => send(confirm.area, confirm.preview))}>
              {pending ? "Sending..." : "Replace"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
