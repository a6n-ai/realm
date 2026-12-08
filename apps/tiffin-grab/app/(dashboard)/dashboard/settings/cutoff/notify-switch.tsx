"use client";

import { Label } from "@foundry/ui/label";
import { Switch } from "@foundry/ui/switch";

export function NotifySwitch({ id, checked, onCheckedChange }: { id: string; checked: boolean; onCheckedChange: (on: boolean) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <Label htmlFor={id}>Notify customers</Label>
    </div>
  );
}
