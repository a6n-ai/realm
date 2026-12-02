import type { ReactNode } from "react";
import { CircleAlertIcon, CircleCheckIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "@foundry/ui/cn";

const TONES = {
  success: { icon: CircleCheckIcon, className: "[--notice-tone:var(--success)]" },
  warning: { icon: TriangleAlertIcon, className: "[--notice-tone:var(--warning)]" },
  danger: { icon: CircleAlertIcon, className: "[--notice-tone:var(--destructive)]" },
} as const;

/** A flat, hairline admin message: a toned icon, a title and one plain explanation. */
export function AdminNotice({ tone, title, children, action }: { tone: keyof typeof TONES; title: string; children: ReactNode; action?: ReactNode }) {
  const { icon: Icon, className } = TONES[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-md border border-[color-mix(in_oklch,var(--notice-tone)_35%,var(--border))] px-4 py-3 text-sm", className)}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-(color:--notice-tone)" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium">{title}</p>
        <p className="text-muted-foreground">{children}</p>
      </div>
      {action}
    </div>
  );
}
