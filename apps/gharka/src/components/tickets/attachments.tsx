import { COMPOSER_LIMITS } from "@foundry/design-system";
import { cn } from "@foundry/ui/cn";
import { X } from "lucide-react";
import type { RefObject } from "react";
import type { ChatAttachment } from "./chat";

const ACCEPT = COMPOSER_LIMITS.accept.join(",");

export function FilePickerInput({ inputRef, onPick }: { inputRef: RefObject<HTMLInputElement | null>; onPick: (files: FileList | null) => void }) {
  return <input ref={inputRef} type="file" accept={ACCEPT} multiple className="hidden" aria-label="Attach images" onChange={(e) => onPick(e.target.files)} />;
}

export function PickedFiles({
  files,
  pending,
  onRemove,
  tone = "customer",
}: {
  files: File[];
  pending?: boolean;
  onRemove: (index: number) => void;
  tone?: "customer" | "staff";
}) {
  if (!files.length) return null;
  const staff = tone === "staff";
  return (
    <ul aria-label="Attached images" className={cn("flex flex-wrap", staff ? "gap-1.5" : "gap-2")}>
      {files.map((f, i) => (
        <li
          key={`${f.name}-${f.size}-${i}`}
          className={cn(
            "inline-flex max-w-full items-center border",
            staff ? "gap-1 rounded-md bg-muted/50 py-1 pr-1 pl-2.5 text-xs" : "gap-1.5 rounded-full border-border bg-card py-1 pr-1.5 pl-3 type-caption",
          )}
        >
          <span className="max-w-44 truncate">{f.name}</span>
          <button
            type="button"
            disabled={pending}
            onClick={() => onRemove(i)}
            aria-label={`Remove ${f.name}`}
            className={cn(
              "inline-flex shrink-0 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50",
              staff ? "size-5 rounded" : "size-7 rounded-full",
            )}
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function BubbleAttachments({
  attachments,
  spaced,
  imgClassName,
  linkClassName,
}: {
  attachments?: ChatAttachment[] | null;
  spaced?: boolean;
  imgClassName?: string;
  linkClassName?: string;
}) {
  if (!attachments?.length) return null;
  return (
    <div className={cn("flex flex-wrap gap-2", spaced && "mt-2")}>
      {attachments.map((a, i) => (
        <a key={i} href={a.href} target="_blank" rel="noreferrer" className={cn("rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", linkClassName)}>
          <img src={a.thumbUrl} alt={a.name} className={cn("size-24 rounded-md border object-cover", imgClassName)} />
        </a>
      ))}
    </div>
  );
}
