"use client";

import Link from "@/lib/web/link";
import { Loader2Icon, type LucideIcon } from "lucide-react";
import * as React from "react";
import { cn } from "@foundry/ui/cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "@foundry/ui/tooltip";

export const ROW_ACTION_CLASS = cn(
  // The 32px hit area overhangs the row instead of making it taller.
  "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground in-[td]:-my-1.5",
  "hover:bg-accent hover:text-foreground",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
);

/** RowActionButton only sets a native `title`; this adds an instant tooltip. */
export const RowActionTooltipButton = React.forwardRef<
  HTMLButtonElement,
  {
    icon: LucideIcon;
    label: string;
    onClick?: () => void;
    disabled?: boolean;
    tone?: string;
    hint?: string;
    href?: string;
    pending?: boolean;
  }
>(function RowActionTooltipButton({ icon: Icon, label, onClick, disabled, tone, hint, href, pending }, ref) {
  const icon = pending ? (
    <Loader2Icon aria-hidden className={cn("size-4 animate-spin", tone)} />
  ) : (
    <Icon className={cn("size-4", tone)} />
  );
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <Tooltip>
      <TooltipTrigger render={
        href ? (
          <Link href={href} prefetch={false} aria-label={label} className={ROW_ACTION_CLASS} onClick={stop}>
            {icon}
          </Link>
        ) : (
          <button
            ref={ref}
            type="button"
            aria-label={label}
            aria-busy={pending || undefined}
            disabled={disabled || pending}
            className={ROW_ACTION_CLASS}
            onClick={(e) => {
              stop(e);
              onClick?.();
            }}
          >
            {icon}
          </button>
        )
      } />
      <TooltipContent side="top">{hint ?? label}</TooltipContent>
    </Tooltip>
  );
});
