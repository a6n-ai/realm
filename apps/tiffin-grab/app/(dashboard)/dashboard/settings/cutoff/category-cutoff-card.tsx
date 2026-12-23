"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { SectionCard } from "@/components/ds";
import { WEEK_DAYS, type DayOfWeek } from "@/db/schema/enums";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";
import type { CategoryCutoff } from "@/lib/settings/category-cutoff.service.types";
import { saveCategoryCutoffAction } from "./actions";
import { NotifySwitch } from "./notify-switch";

const DAILY = "daily";
const DAY_NAME: Record<DayOfWeek, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

export function CategoryCutoffCard({ categories }: { categories: CategoryCutoff[] }) {
  return (
    <SectionCard
      title="Cutoff by category"
      subtitle="Day before closes each delivery on its own. Weekly closes a Monday to Sunday delivery week on a day of the week before. A week already past that time locks as soon as you save, so the switch emails the category's customers."
    >
      <ul className="divide-y">
        {categories.map((c) => <CategoryRow key={c.key} category={c} />)}
      </ul>
    </SectionCard>
  );
}

function CategoryRow({ category }: { category: CategoryCutoff }) {
  const router = useRouter();
  const [day, setDay] = useState<string>(category.weekday ?? DAILY);
  const [hour, setHour] = useState(category.hour == null ? "18" : String(category.hour));
  const [error, setError] = useState<string | null>(null);
  const [notify, setNotify] = useState(true);
  const [pending, start] = useTransition();

  const weekly = day !== DAILY;
  const parsed = Number(hour);
  const hourOk = hour !== "" && Number.isInteger(parsed) && parsed >= 0 && parsed <= 23;
  const changed = day !== (category.weekday ?? DAILY) || (weekly && parsed !== category.hour);

  const save = () =>
    start(async () => {
      setError(null);
      const res = await saveCategoryCutoffAction({ key: category.key, weekday: weekly ? (day as DayOfWeek) : null, hour: weekly ? parsed : null, notify });
      if ("error" in res) return setError(res.error);
      toast.success(res.message ?? "Cutoff saved");
      router.refresh();
    });

  return (
    <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
      <p className="min-w-32 flex-1 text-sm font-medium">{category.name}</p>
      <Select value={day} onValueChange={(v) => setDay(v ?? DAILY)}>
        <SelectTrigger className="w-44" aria-label={`${category.name} cutoff`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DAILY}>Day before</SelectItem>
          {WEEK_DAYS.map((d) => <SelectItem key={d} value={d}>Weekly on {DAY_NAME[d]}</SelectItem>)}
        </SelectContent>
      </Select>
      {weekly ? (
        <>
          <Input type="number" inputMode="numeric" min={0} max={23} value={hour} onChange={(e) => setHour(e.target.value)} className="w-20" aria-label={`${category.name} cutoff hour (0–23)`} />
          <span className="text-muted-foreground text-xs">{hourOk ? cutoffTime(parsed) : "0–23"}</span>
        </>
      ) : null}
      <NotifySwitch id={`notify-${category.key}`} checked={notify} onCheckedChange={setNotify} />
      <Button size="sm" variant="outline" disabled={pending || !changed || (weekly && !hourOk)} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
      {error ? <p role="alert" className="text-destructive w-full text-xs">{error}</p> : null}
    </li>
  );
}
