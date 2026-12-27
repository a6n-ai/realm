"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/lib/web/navigation";
import { showError, toast } from "@foundry/ui/toast";
import type { ActionResult } from "@/lib/actions/action-result";
import { SaveBar, SwitchList } from "@/components/ds/switch-list";

export interface EmailTypeRow {
  event: string;
  label: string;
  category: string;
  categoryLabel: string;
  tracked: boolean;
  locked: boolean;
}

export const LOCKED_COPY = "Login and security emails stay untracked so they don't land in spam.";

const groupByCategory = (rows: EmailTypeRow[]) => {
  const groups = new Map<string, EmailTypeRow[]>();
  for (const t of rows) groups.set(t.categoryLabel, [...(groups.get(t.categoryLabel) ?? []), t]);
  return groups;
};

export function TrackedEmailsForm({
  types,
  onSave,
}: {
  types: EmailTypeRow[];
  onSave: (events: string[]) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(() => types.filter((t) => t.tracked).map((t) => t.event));
  const [draft, setDraft] = useState(saved);
  const [pending, start] = useTransition();
  const dirty = draft.length !== saved.length || draft.some((e) => !saved.includes(e));
  const trackable = types.filter((t) => !t.locked).length;

  const save = () =>
    start(async () => {
      const res = await onSave(draft);
      const message = "error" in res ? res.error : undefined;
      showError(message);
      if (!message) {
        setSaved(draft);
        toast.success("Tracked emails saved");
        router.refresh();
      }
    });

  return (
    <div className="flex flex-col gap-6">
      <SaveBar
        status={`${draft.length} of ${trackable} emails tracked${dirty ? " · unsaved changes" : ""}`}
        dirty={dirty}
        pending={pending}
        onReset={() => setDraft(saved)}
        onSave={save}
      />
      <div className="grid items-start gap-6 md:grid-cols-2">
        {[...groupByCategory(types)].map(([group, rows]) => {
          const on = rows.filter((r) => draft.includes(r.event)).length;
          return (
            <section key={group} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-medium">{group}</h3>
                {!rows[0]?.locked && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {on} of {rows.length} tracked
                  </span>
                )}
              </div>
              {rows[0]?.locked && <p className="text-xs text-muted-foreground">{LOCKED_COPY}</p>}
              <SwitchList
                rows={rows.map((r) => ({
                  id: r.event,
                  label: r.label,
                  checked: draft.includes(r.event),
                  disabled: r.locked || pending,
                  onChange: (v: boolean) => setDraft((d) => (v ? [...d, r.event] : d.filter((e) => e !== r.event))),
                }))}
              />
            </section>
          );
        })}
      </div>
    </div>
  );
}
