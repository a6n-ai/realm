"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@foundry/ui/button";
import { Label } from "@foundry/ui/label";
import { Input } from "@foundry/ui/input";
import { Skeleton } from "@foundry/ui/skeleton";
import { saveCutoffHour } from "./actions";

const LABEL = "Selection cutoff hour (0–23)";
const HINT = "Orders for a day lock at this hour the day before, in the app timezone.";

export function CutoffHourForm({ cutoffHour }: { cutoffHour: number }) {
  const router = useRouter();
  const [hour, setHour] = useState(String(cutoffHour));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      setError(null);
      try {
        // Number("") is 0, which would save midnight.
        const res = await saveCutoffHour(hour.trim() === "" ? Number.NaN : Number(hour));
        if ("error" in res) return setError(res.error);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to save");
      }
    });

  return (
    <div className="grid max-w-md gap-4">
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      <div>
        <Label htmlFor="cutoff-hour">{LABEL}</Label>
        <Input id="cutoff-hour" type="number" min={0} max={23} step={1} required value={hour} onChange={(e) => setHour(e.target.value)} />
        <p className="text-muted-foreground mt-1 text-xs">{HINT}</p>
      </div>
      <Button onClick={save} disabled={pending} className="w-fit">Save</Button>
    </div>
  );
}

export function CutoffHourSkeleton() {
  return (
    <div className="grid max-w-md gap-4">
      <div>
        <Label>{LABEL}</Label>
        <Skeleton className="mt-1 h-9 w-full" />
        <p className="text-muted-foreground mt-1 text-xs">{HINT}</p>
      </div>
      <Skeleton className="h-9 w-16" />
    </div>
  );
}
