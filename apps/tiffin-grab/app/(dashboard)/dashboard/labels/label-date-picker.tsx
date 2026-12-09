"use client";

import { useRouter, useSearchParams } from "@/lib/web/navigation";
import { useTransition } from "react";
import { Button } from "@foundry/ui/button";
import { DateInput } from "@/components/dashboard/date-fields";

// Shared by the Labels and Dispatch pages: Dispatch must pass basePath, or a date change lands on Labels.
export function LabelDatePicker({
  date,
  today,
  basePath = "/dashboard/labels",
}: {
  date: string;
  today: string;
  basePath?: string;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const tab = sp.get("tab");
  const category = sp.get("category");
  const [pending, startTransition] = useTransition();

  // Keep the open tab and category across days; its page/sort/search reset with the new day's data.
  const go = (next: string) => {
    if (!next) return;
    startTransition(() => router.push(`${basePath}?date=${next}${tab ? `&tab=${encodeURIComponent(tab)}` : ""}${category ? `&category=${encodeURIComponent(category)}` : ""}`));
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="label-date" className="text-sm font-medium">
        Delivery date
      </label>
      <DateInput
        id="label-date"
        value={date}
        disabled={pending}
        onChange={go}
      />
      {date !== today ? (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => go(today)}>
          Today
        </Button>
      ) : null}
    </div>
  );
}
