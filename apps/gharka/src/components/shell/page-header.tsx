import { ConsoleLink, type ConsoleSearch } from "@foundry/console/router";
import { SidebarTrigger } from "@foundry/ui/sidebar";
import { Fragment, type ReactNode, useEffect } from "react";
import { CreateNewMenu } from "./add-new";

export type Crumb = { label: string; to?: string; search?: ConsoleSearch };

// Vercel's two rows: a top bar (breadcrumb left, Create New right), then the big page title.
// `title` overrides the big title when the breadcrumb is longer than it (Settings / Account under "Settings").
export function PageHeader({
  crumbs,
  title: titleOverride,
  heading,
  badge,
  actions,
  description,
}: {
  crumbs: Crumb[];
  title?: string;
  /** Replaces the big title, e.g. with a field that renames it. It must carry its own h1. */
  heading?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  description?: string;
}) {
  const last = crumbs.length - 1;
  const title = titleOverride ?? crumbs[last]?.label;

  useEffect(() => {
    if (title) document.title = `${title} · Gharka`;
  }, [title]);

  return (
    <>
      <header className="border-b">
        <div className="flex h-14 items-center justify-between gap-2 px-3">
          <div className="flex min-w-0 items-center gap-2">
            <SidebarTrigger size="icon" />
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 px-2 text-sm text-muted-foreground">
              {crumbs.map((c, i) => (
                <Fragment key={c.label}>
                  {i > 0 ? (
                    <span aria-hidden className="text-border">
                      /
                    </span>
                  ) : null}
                  {c.to && i < last ? (
                    <ConsoleLink to={c.to} search={c.search} className="shrink-0 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                      {c.label}
                    </ConsoleLink>
                  ) : (
                    <span className={i === last ? "truncate font-medium text-foreground" : "truncate"} aria-current={i === last ? "page" : undefined}>
                      {c.label}
                    </span>
                  )}
                </Fragment>
              ))}
            </nav>
          </div>
          <div className="flex shrink-0 justify-end">
            <CreateNewMenu />
          </div>
        </div>
      </header>
      {title ? (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 px-4 pt-8 pb-6">
          <div className={heading ? "grid min-w-0 flex-1 basis-64 gap-1" : "grid min-w-0 gap-1"}>
            <div className="flex min-w-0 items-center gap-2">
              {heading ?? <h1 className="truncate text-3xl font-semibold tracking-tight">{title}</h1>}
              {badge}
            </div>
            {description ? <p className="text-base text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2 self-start">{actions}</div> : null}
        </div>
      ) : null}
    </>
  );
}
