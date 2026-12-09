"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "@/lib/web/navigation";
import { DownloadIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { ResponsiveDialog } from "@/components/ds";
import { customerExportColumnsFor } from "@/lib/customers/customer-export";

/** Pick columns, then download the listing with the filters and sort open now; every page, not just the visible one. */
export function CustomersExportButton({ canFinance }: { canFinance: boolean }) {
  const searchParams = useSearchParams();
  const columns = useMemo(() => customerExportColumnsFor(canFinance), [canFinance]);
  const allKeys = useMemo(() => columns.map((c) => c.key as string), [columns]);

  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>(() => [...allKeys]);

  function openDialog(next: boolean) {
    if (next) setSelected([...allKeys]);
    setOpen(next);
  }

  function toggle(key: string, on: boolean) {
    setSelected((prev) => (on ? (prev.includes(key) ? prev : [...prev, key]) : prev.filter((k) => k !== key)));
  }

  function download() {
    if (selected.length === 0) return;
    const qs = new URLSearchParams(searchParams.toString());
    qs.delete("page");
    qs.delete("size");
    qs.set("columns", allKeys.filter((k) => selected.includes(k)).join(","));
    setOpen(false);
    window.location.href = `/api/customers/export?${qs.toString()}`;
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={openDialog}
      trigger={
        <Button variant="outline">
          <DownloadIcon className="size-4" />
          Export
        </Button>
      }
      title="Export customers"
      description="Pick which columns to include. The download uses the filters and sort you have open now."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelected([...allKeys])}>
              Select all
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelected([])}>
              Clear
            </Button>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={selected.length === 0} onClick={download}>
              <DownloadIcon className="size-4" />
              Download
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid gap-2 sm:grid-cols-2">
        {columns.map((c) => (
          <label key={c.key} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={selected.includes(c.key)}
              onChange={(e) => toggle(c.key, e.target.checked)}
              className="size-4 shrink-0"
            />
            {c.label}
          </label>
        ))}
      </div>
    </ResponsiveDialog>
  );
}
