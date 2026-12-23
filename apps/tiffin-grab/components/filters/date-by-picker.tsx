"use client";

import { usePathname, useSearchParams } from "@/lib/web/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@foundry/ui/select";
import { useListNav } from "@/components/ds";

/** The first option is the default and leaves `?dateBy=` off the URL. */
export function DateByPicker({ value, options }: { value: string; options: readonly { value: string; label: string }[] }) {
  const nav = useListNav();
  const pathname = usePathname();
  const params = useSearchParams();
  const change = (v: string) => {
    const sp = new URLSearchParams(params.toString());
    if (v === options[0]?.value) sp.delete("dateBy");
    else sp.set("dateBy", v);
    sp.delete("page");
    nav(`${pathname}?${sp.toString()}`);
  };
  return (
    <Select value={value} onValueChange={change}>
      <SelectTrigger aria-label="Date filter type" className="w-52">
        {/* Radix only fills SelectValue after the first open. */}
        <SelectValue>{options.find((o) => o.value === value)?.label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
