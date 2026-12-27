import { runAction } from "@foundry/ui/admin/run-action";
import { Switch } from "@foundry/ui/switch";
import { useRouter } from "@tanstack/react-router";
import { useId, useState } from "react";
import { errorText } from "../../lib/error-copy";

/** One on/off setting that saves as it is flipped. */
export function SettingSwitch({ title, description, checked, save, saved }: { title: string; description: string; checked: boolean; save: (on: boolean) => Promise<unknown>; saved: (on: boolean) => string }) {
  const router = useRouter();
  const id = useId();
  const [pending, setPending] = useState(false);

  async function change(on: boolean) {
    setPending(true);
    try {
      await runAction(() => save(on), saved(on), () => router.invalidate(), errorText);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid min-w-0 gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {title}
        </label>
        <p id={`${id}-text`} className="max-w-prose text-sm text-muted-foreground">
          {description}
        </p>
      </div>
      <Switch id={id} aria-describedby={`${id}-text`} checked={checked} disabled={pending} onCheckedChange={(on) => void change(on)} />
    </div>
  );
}
