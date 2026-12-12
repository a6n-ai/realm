import { runAction } from "@foundry/ui/admin/run-action";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { useRouter } from "@tanstack/react-router";
import { ArchiveIcon, PencilIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";
import { errorText } from "../../lib/error-copy";

export const StatusBadge = ({ active }: { active: boolean }) =>
  active ? (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ok">
      <span aria-hidden className="size-1.5 rounded-full bg-ok" />
      Active
    </span>
  ) : (
    <Badge variant="outline" className="font-normal [--ui-badge-tone:var(--muted-foreground)]">
      Retired
    </Badge>
  );

/** Edit and Retire or Restore, shown in the row. Render it only for someone who may change the list. */
export function RowActions({
  noun,
  active,
  onEdit,
  setActive,
  errorText: text = errorText,
}: {
  noun: string;
  active: boolean;
  onEdit: () => void;
  setActive: (active: boolean) => Promise<unknown>;
  errorText?: (err: unknown) => string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function toggle() {
    setPending(true);
    const done = `${noun[0].toUpperCase()}${noun.slice(1)} ${active ? "retired" : "restored"}`;
    await runAction(() => setActive(!active), done, () => router.invalidate(), text);
    setPending(false);
  }
  const verb = active ? "Retire" : "Restore";
  return (
    <div className="flex justify-end gap-1">
      <Button variant="ghost" size="icon" aria-label={`Edit ${noun}`} title={`Edit ${noun}`} disabled={pending} onClick={onEdit}>
        <PencilIcon />
      </Button>
      <Button variant="ghost" size="icon" aria-label={`${verb} ${noun}`} title={`${verb} ${noun}`} disabled={pending} onClick={() => void toggle()}>
        {active ? <ArchiveIcon /> : <RotateCcwIcon />}
      </Button>
    </div>
  );
}
