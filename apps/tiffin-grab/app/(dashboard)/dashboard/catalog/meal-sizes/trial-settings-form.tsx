"use client";

import { useState, useTransition } from "react";
import Link from "@/lib/web/link";
import { useRouter } from "@/lib/web/navigation";
import { Button } from "@foundry/ui/button";
import { Label } from "@foundry/ui/label";
import { Switch } from "@foundry/ui/switch";
import { Skeleton } from "@foundry/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { unwrapAction } from "@/lib/actions/unwrap";
import { trialDaysCap, type TrialSettings } from "@/lib/trial/schedule";
import { saveTrialSettings } from "./actions";

const HINT =
  "A trial rides one delivery frequency: its days are the days a trial can be sent. When creating a trial, staff or the customer pick 1 to max days of them as eating days; one tiffin arrives on each, within one week.";
const MEAL_HINT = "A meal trial is one delivery on a day of this option. The customer picks how many meals, between min and max, and chooses the dishes.";

type Frequency = { key: string; name: string; weekdays: string[] };
type Category = { key: string; name: string; active: boolean; unit: "tiffin" | "meal"; ordering: "days" | "quantity"; weeklyMax: number };

const dayName = (d: string) => d.charAt(0).toUpperCase() + d.slice(1);

export function TrialSettingsForms({ forms }: { forms: React.ComponentProps<typeof TrialSettingsForm>[] }) {
  return <div className="flex flex-col gap-6">{forms.map((f) => <TrialSettingsForm key={f.category.key} {...f} />)}</div>;
}

export function TrialSettingsForm({ category, value, frequencies }: { category: Category; value: TrialSettings; frequencies: Frequency[] }) {
  const router = useRouter();
  const [on, setOn] = useState(value.maxDays != null);
  const [frequencyKey, setFrequencyKey] = useState(value.frequencyKey ?? frequencies[0]?.key ?? "");
  const [maxDays, setMaxDays] = useState(value.maxDays ?? 1);
  const [minUnits, setMinUnits] = useState<number | null>(value.minUnits);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  const frequency = frequencies.find((f) => f.key === frequencyKey);
  const meals = category.ordering === "quantity";
  const word = meals ? category.unit : "day";
  const cap = Math.max(meals ? category.weeklyMax : trialDaysCap(frequency?.weekdays ?? []), 1);
  // A frequency with fewer days pulls max down with it.
  const max = Math.min(maxDays, cap);
  const min = minUnits == null ? null : Math.min(minUnits, max);
  const counts = Array.from({ length: cap }, (_, i) => i + 1);
  const plural = (n: number) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const id = (part: string) => `trial-${part}-${category.key}`;
  const edit = (fn: () => void) => { setSaved(false); fn(); };

  const save = () =>
    start(async () => {
      setError(null);
      try {
        await unwrapAction(saveTrialSettings(category.key, on ? { frequencyKey, maxDays: max, minUnits: meals ? min : null } : { frequencyKey: null, maxDays: null, minUnits: null }));
        setSaved(true);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to save");
      }
    });

  const heading = `${category.name}${category.active ? "" : " (inactive)"}`;
  if (frequencies.length === 0) {
    return (
      <div className="grid max-w-lg gap-2">
        <h3 className="text-sm font-medium">{heading}</h3>
        <p className="text-muted-foreground text-sm">Add a delivery option for {category.name} first</p>
        <Link href="/dashboard/catalog/delivery-frequencies" className="text-primary w-fit text-sm hover:underline">Go to delivery options</Link>
      </div>
    );
  }

  return (
    <div className="grid max-w-lg gap-5">
      <h3 className="text-sm font-medium">{heading}</h3>
      <p className="text-muted-foreground text-sm text-pretty">{meals ? MEAL_HINT : HINT}</p>
      <Label htmlFor={id("on")} className="flex items-center gap-3 font-normal">
        <Switch id={id("on")} checked={on} onCheckedChange={(v) => edit(() => setOn(v))} />
        Offer trials
      </Label>
      <fieldset data-meals={meals} disabled={!on} className="grid gap-5 disabled:opacity-50 sm:grid-cols-[1fr_auto] sm:data-[meals=true]:grid-cols-[1fr_auto_auto]">
        <div className="grid gap-2">
          <Label htmlFor={id("frequency")}>Delivery frequency</Label>
          <Select value={frequencyKey} onValueChange={(v) => edit(() => setFrequencyKey(v))}>
            <SelectTrigger id={id("frequency")}><SelectValue placeholder="Pick a frequency" /></SelectTrigger>
            <SelectContent>
              {frequencies.map((f) => <SelectItem key={f.key} value={f.key}>{f.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {frequency && <p className="text-muted-foreground text-xs">Sent {frequency.weekdays.map(dayName).join(" · ")}</p>}
        </div>
        {meals ? (
        <div className="grid content-start gap-2">
          <Label htmlFor={id("min")}>Min {word}s</Label>
          <Select value={min == null ? "none" : String(min)} onValueChange={(v) => edit(() => setMinUnits(v === "none" ? null : Number(v)))}>
            <SelectTrigger id={id("min")} className="w-32"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No minimum</SelectItem>
              {counts.filter((n) => n <= max).map((n) => <SelectItem key={n} value={String(n)}>{plural(n)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        ) : null}
        <div className="grid content-start gap-2">
          <Label htmlFor={id("max")}>Max {word}s</Label>
          <Select value={String(max)} onValueChange={(v) => edit(() => setMaxDays(Number(v)))}>
            <SelectTrigger id={id("max")} className="w-32"><SelectValue /></SelectTrigger>
            <SelectContent>
              {counts.map((n) => <SelectItem key={n} value={String(n)}>{plural(n)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </fieldset>
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={pending || (on && !frequency)} className="w-fit">Save</Button>
        {saved && <span className="text-muted-foreground text-sm" aria-live="polite">Saved</span>}
      </div>
    </div>
  );
}

export function TrialSettingsSkeleton() {
  return (
    <div className="grid max-w-lg gap-5">
      <p className="text-muted-foreground text-sm text-pretty">{HINT}</p>
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
    </div>
  );
}
