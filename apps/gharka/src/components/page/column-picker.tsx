import { MultiSelectContent, MultiSelectRoot, MultiSelectRow, MultiSelectTrigger } from "@foundry/ui/admin/multi-select";
import { localStore } from "@foundry/ui/safe-storage";
import { Columns3Icon } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";

export type ColumnGroup = { label?: string; columns: { id: string; name: string }[] };

const CHANGED = "gharka:columns";
const subscribe = (notify: () => void) => {
  window.addEventListener(CHANGED, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(CHANGED, notify);
    window.removeEventListener("storage", notify);
  };
};

/** The saved choice, without ids that no longer exist; the defaults when nothing usable is saved. */
export function savedColumns(raw: string | null, ids: string[], defaults: string[]): string[] {
  try {
    const saved = JSON.parse(raw ?? "null");
    return Array.isArray(saved) ? ids.filter((id) => saved.includes(id)) : defaults;
  } catch {
    return defaults;
  }
}

/** Which columns a table shows. The choice is per device: each station keeps the columns it works with. */
export function useColumns(storageKey: string, ids: string[], defaults: string[]) {
  const raw = useSyncExternalStore(subscribe, () => localStore.get(storageKey), () => null);
  const shown = useMemo(() => savedColumns(raw, ids, defaults), [raw, ids, defaults]);
  const save = (next: string[]) => {
    localStore.setJson(storageKey, next);
    window.dispatchEvent(new Event(CHANGED));
  };
  return { shown, save };
}

export function ColumnPicker({ groups, shown, onChange }: { groups: ColumnGroup[]; shown: string[]; onChange: (next: string[]) => void }) {
  const all = groups.flatMap((g) => g.columns.map((c) => c.id));
  const picked = all.filter((id) => shown.includes(id));
  return (
    <MultiSelectRoot>
      <MultiSelectTrigger>
        <Columns3Icon className="inline size-4" /> Columns {picked.length}/{all.length}
      </MultiSelectTrigger>
      <MultiSelectContent align="end" aria-label="Columns" className="max-h-(--available-height) overflow-y-auto">
        {groups.map((g) => {
          const ids = g.columns.map((c) => c.id);
          const full = ids.every((id) => picked.includes(id));
          return (
            <div key={g.label ?? "all"} role="group" aria-label={g.label} className="grid gap-0.5">
              {g.label ? (
                <div className="flex items-center justify-between gap-2 px-2 pt-2 pb-1 text-xs text-muted-foreground">
                  <span className="font-medium">{g.label}</span>
                  <button
                    type="button"
                    aria-label={`${full ? "Clear" : "Select"} all ${g.label} columns`}
                    className="rounded-sm px-1.5 py-0.5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    onClick={() => onChange(full ? picked.filter((id) => !ids.includes(id)) : [...new Set([...picked, ...ids])])}
                  >
                    {full ? "Clear" : "Select all"}
                  </button>
                </div>
              ) : null}
              {g.columns.map((c) => (
                <MultiSelectRow
                  key={c.id}
                  name={c.name}
                  checked={picked.includes(c.id)}
                  onChange={() => onChange(picked.includes(c.id) ? picked.filter((id) => id !== c.id) : [...picked, c.id])}
                  onSelectOnly={() => onChange([c.id])}
                  onSelectAll={() => onChange(all)}
                  selectedCount={picked.length}
                  totalCount={all.length}
                />
              ))}
            </div>
          );
        })}
      </MultiSelectContent>
    </MultiSelectRoot>
  );
}
