"use client";

import * as React from "react";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";

export function SaveStep({
  count,
  saving,
  onBack,
  onSave,
}: {
  count: number;
  saving: boolean;
  onBack: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = React.useState("");
  const trimmed = name.trim();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed && !saving) onSave(trimmed);
      }}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor="group-name" className="text-sm font-medium">Group name</label>
        <Input id="group-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Brampton big spenders" className="max-w-sm" autoFocus />
      </div>
      <p className="text-muted-foreground text-sm">{count} {count === 1 ? "customer" : "customers"} will be saved in this group.</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onBack} disabled={saving}>Back</Button>
        <Button type="submit" disabled={!trimmed || saving}>{saving ? "Saving…" : "Save group"}</Button>
      </div>
    </form>
  );
}
