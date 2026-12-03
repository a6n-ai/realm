"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "@foundry/ui/toast";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import type { StoreSaved, StoreValues } from "@/lib/google/merchant/store-settings";
import { saveStoreSection } from "./actions";
import { SettingsCard } from "./settings-card";
import { RETURN_LABEL, STORE_SECTIONS, type Field } from "./store-sections";

type Section = (typeof STORE_SECTIONS)[number];

/** One part of the store as a settings card: edit, Save, and a clear line about what to do next. */
export function StoreSection({ section, saved, defaults, sentAt, savedAt, timezone }: { section: Section; saved: StoreSaved; defaults: StoreValues; sentAt: number | null; savedAt: number | null; timezone: string }) {
  const router = useRouter();
  const keys = section.fields.map((f) => f.key);
  const initial = Object.fromEntries(keys.map((k) => [k, saved[k] ?? ""])) as Record<string, string>;
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [pending, start] = useTransition();
  const dirty = keys.some((k) => (values[k] ?? "") !== (initial[k] ?? ""));
  const unsent = sentAt === null || (savedAt !== null && savedAt > sentAt);
  const when = (at: number) => new Date(at).toLocaleString("en-CA", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" });

  const set = (key: string, v: string) => {
    setJustSaved(false);
    setValues((cur) => ({ ...cur, [key]: v }));
  };
  const save = () =>
    start(async () => {
      const res = await saveStoreSection(section.area, values);
      if ("error" in res) return setError(res.error);
      setError(null);
      setJustSaved(true);
      toast.success(`${section.title} saved`);
      router.refresh();
    });

  const control = (f: Field) => {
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

  const hint = error ? (
    <span role="alert" className="text-destructive">
      {error}
    </span>
  ) : dirty ? (
    "You have unsaved changes."
  ) : justSaved || (unsent && sentAt !== null) ? (
    <>
      Saved. Next, press <strong className="text-foreground font-medium">Sync business info</strong> to send it to Google.{" "}
      <a href="#sync" className="text-foreground underline underline-offset-4">
        Go to Sync
      </a>
    </>
  ) : sentAt === null ? (
    <>
      Not sent yet. Save, then{" "}
      <a href="#sync" className="text-foreground underline underline-offset-4">
        sync business info
      </a>
      .
    </>
  ) : (
    "A blank field keeps the default shown in it."
  );

  return (
    <SettingsCard
      id={`store-${section.area}`}
      title={section.title}
      description={section.description}
      status={unsent ? <Badge variant="warning">{sentAt === null ? "Not sent yet" : "Saved, not sent"}</Badge> : <Badge variant="success">Sent {when(sentAt!)}</Badge>}
      hint={hint}
      action={
        <Button type="button" size="sm" disabled={!dirty || pending} onClick={save}>
          {pending ? (
            <>
              <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Saving
            </>
          ) : (
            "Save"
          )}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {section.fields.map((f) => (
          <div key={f.key} className="flex flex-col gap-2">
            <Label htmlFor={`store-${f.key}`}>{f.label}</Label>
            {control(f)}
            {f.help ? <p className="text-muted-foreground text-xs">{f.help}</p> : null}
          </div>
        ))}
      </div>
    </SettingsCard>
  );
}
