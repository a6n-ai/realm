import Link from "@/lib/web/link";
import { CalendarDaysIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { Badge } from "@/components/reui/badge";
import type { OverviewData } from "@/lib/overview/overview-core";
import { FooterLink } from "./footer-link";
import { formatDateOnly } from "@/lib/format/datetime";

const STATE = {
  released: { label: "Released", variant: "success-light" },
  ready: { label: "Ready, not released", variant: "warning-light" },
  draft: { label: "Draft", variant: "warning-light" },
  missing: { label: "Not started", variant: "destructive-light" },
} as const;

const weekLabel = (monday: string) =>
  formatDateOnly(monday, { mode: "short" });

export function MenusCardView({ data: { rows, canEdit } }: { data: Awaited<ReturnType<OverviewData["menusData"]>> }) {
  return (
    <ChartCard title="Weekly menus" subtitle="Released weeks are what customers pick from">
      <ul className="flex flex-col divide-y">
        {rows.map((r) => {
          const state = STATE[(r.week?.status ?? "missing") as keyof typeof STATE];
          return (
          <li key={r.key} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <CalendarDaysIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">
                {r.title} · {weekLabel(r.monday)}
              </div>
              <div className="text-muted-foreground truncate text-xs">{r.week ? `${r.week.itemCount} dishes` : "no menu yet"}</div>
            </div>
            <Badge variant={state.variant}>{state.label}</Badge>
            {r.week?.status !== "released" && (r.week || canEdit) ? (
              <Button size="sm" variant="outline" render={<Link href={r.week ? `/dashboard/menus/${r.week.publicId}` : "/dashboard/menus"} />}>{r.week ? "Open" : "Create"}</Button>
            ) : null}
          </li>
          );
        })}
      </ul>
      <FooterLink href="/dashboard/menus">Weekly menus</FooterLink>
    </ChartCard>
  );
}
