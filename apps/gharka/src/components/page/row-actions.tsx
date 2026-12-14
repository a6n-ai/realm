import { runAction } from "@foundry/ui/admin/run-action";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Tooltip } from "@foundry/ui/admin/tooltip";
import { useRouter } from "@tanstack/react-router";
import { ArchiveIcon, PencilIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { type ComponentProps, useState } from "react";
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

/** An icon action with a tooltip saying what it does. Its hover motion is in styles.css. */
export function ActionButton({ tip, ...props }: ComponentProps<typeof Button> & { tip: string }) {
  return (
    <Tooltip text={tip}>
      <Button variant="ghost" size="icon" {...props} />
    </Tooltip>
  );
}

/** Edit, Retire or Restore and, where given, Delete, shown in the row. Render it only for someone who may change the list. */
export function RowActions({
  noun,
  active,
  onEdit,
  setActive,
  onDelete,
  errorText: text = errorText,
}: {
  noun: string;
  active: boolean;
  onEdit: () => void;
  setActive: (active: boolean) => Promise<unknown>;
  onDelete?: () => void;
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
      <ActionButton tip={`Edit ${noun}`} aria-label={`Edit ${noun}`} disabled={pending} onClick={onEdit}>
        <PencilIcon />
      </ActionButton>
      <ActionButton tip={`${verb} ${noun}`} aria-label={`${verb} ${noun}`} disabled={pending} onClick={() => void toggle()}>
        {active ? <ArchiveIcon /> : <RotateCcwIcon />}
      </ActionButton>
      {onDelete ? (
        <ActionButton tip={`Delete ${noun}`} aria-label={`Delete ${noun}`} disabled={pending} onClick={onDelete}>
          <Trash2Icon />
        </ActionButton>
      ) : null}
    </div>
  );
}
