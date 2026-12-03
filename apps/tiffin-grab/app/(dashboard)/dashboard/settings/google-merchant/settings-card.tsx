import type { ReactNode } from "react";

/**
 * A settings section in the Vercel manner: title and description on top, the controls in the middle, and a
 * footer strip with what to know on the left and the one action on the right.
 */
export function SettingsCard({
  id,
  title,
  description,
  status,
  children,
  hint,
  action,
}: {
  id: string;
  title: string;
  description?: string;
  /** A status pill or small control, top right. */
  status?: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="border-border bg-card scroll-mt-24 overflow-hidden rounded-xl border">
      <header className="flex items-start justify-between gap-4 px-6 pt-6">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={`${id}-title`} className="text-base font-semibold tracking-tight">
            {title}
          </h2>
          {description ? <p className="text-muted-foreground text-sm text-pretty">{description}</p> : null}
        </div>
        {status ? <div className="shrink-0">{status}</div> : null}
      </header>
      <div className="px-6 py-5">{children}</div>
      {hint || action ? (
        <footer className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-6 py-3">
          <div className="text-muted-foreground min-w-0 flex-1 text-sm">{hint}</div>
          {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </footer>
      ) : null}
    </section>
  );
}
