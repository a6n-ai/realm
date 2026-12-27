"use client";

import { Fragment, createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "@/lib/web/link";
import { usePathname, useRouter, useSearchParams } from "@/lib/web/navigation";
import { deriveBreadcrumbs } from "@foundry/design-system";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@foundry/ui/breadcrumb";
import { sessionStore } from "@foundry/ui/safe-storage";
import { labelForSegment } from "@/components/ds/route-labels";
import { pluginAt } from "@/lib/plugins";

type Labels = { set: (segment: string, label: string | null) => void; overrides: Record<string, string> };
const Ctx = createContext<Labels | null>(null);

export function BreadcrumbLabelsProvider({ children }: { children: ReactNode }) {
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const set = (segment: string, label: string | null) =>
    setOverrides((o) => {
      if (label === null) {
        if (!(segment in o)) return o;
        const { [segment]: _, ...rest } = o;
        return rest;
      }
      return o[segment] === label ? o : { ...o, [segment]: label };
    });
  return <Ctx.Provider value={{ set, overrides }}>{children}</Ctx.Provider>;
}

export function BreadcrumbLabel({ segment, label }: { segment: string; label: string }) {
  const ctx = useContext(Ctx);
  const set = ctx?.set;
  useEffect(() => {
    set?.(segment, label);
    return () => set?.(segment, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `set` is recreated per render; segment/label drive it.
  }, [segment, label]);
  return null;
}

// Last full URL per path, so a crumb returns to the filtered list. Storage may throw (private mode).
const KEY = (path: string) => `crumb:${path}`;
const remembered = (path: string) => sessionStore.get(KEY(path)) ?? path;

export function AppBreadcrumbs() {
  const overrides = useContext(Ctx)?.overrides;
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    sessionStore.set(KEY(pathname), search ? `${pathname}?${search}` : pathname);
  }, [pathname, search]);

  const plugin = pluginAt(pathname);
  // A plugin is opened from the marketplace, so its page leads back there.
  const crumbs = plugin
    ? [...deriveBreadcrumbs("/dashboard/settings/integrations/plugin", labelForSegment).slice(0, -1), { label: plugin.label }]
    : deriveBreadcrumbs(pathname.replace("/settings/payments/", "/settings/"), labelForSegment, overrides);
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {crumbs.map((c, i) => (
          <Fragment key={i}>
            <BreadcrumbItem>
              {c.href ? (
                // Plain href for SSR; the remembered URL is read on click.
                <BreadcrumbLink render={<Link
                    href={c.href}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      router.push(remembered(c.href!));
                    }} />}>
                    {c.label}
                  </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{c.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {i < crumbs.length - 1 && <BreadcrumbSeparator>/</BreadcrumbSeparator>}
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
