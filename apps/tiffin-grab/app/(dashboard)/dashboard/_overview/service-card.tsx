import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import type { Part } from "@/components/dashboard/analytics/chart-math";
import { SegmentedBar } from "@/components/dashboard/analytics/charts";
import type { OverviewData } from "@/lib/overview/overview-core";
import { FooterLink } from "./footer-link";
import { Badge } from "@/components/reui/badge";
import Link from "@/lib/web/link";

const hourLabel = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`;

export function ServiceCardView({ data }: { data: Awaited<ReturnType<OverviewData["serviceData"]>> }) {
  const { kitchen, scheduled, delivered } = data;
  return (
    <ChartCard title="Today's service" subtitle={`Order cutoff ${hourLabel(data.cutoffHour)} the evening before`}>
      {data.total === 0 ? (
        <p className="text-muted-foreground text-sm">No deliveries today.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-medium tracking-tight tabular-nums">
              {delivered}/{scheduled}
            </span>
            <span className="text-muted-foreground text-sm">delivered of scheduled</span>
          </div>
          <SegmentedBar
            withList
            parts={([
              { label: "Delivered", value: delivered, tone: "success" },
              { label: "On the way", value: scheduled - delivered, tone: "c2" },
              { label: "On hold", value: data.onHold, tone: "warning" },
              { label: "Paused", value: data.paused, tone: "c4" },
              { label: "Cancelled", value: data.cancelled, tone: "destructive" },
            ] satisfies Part[]).filter((p) => p.value > 0)}
          />
          {kitchen.length === 0 ? (
            <span className="text-muted-foreground text-xs">Kitchen counts need a released menu for today.</span>
          ) : (
            kitchen.map(({ key, name, sizes }) => (
              <div key={key} className="flex flex-wrap items-center gap-1.5">
                {kitchen.length > 1 ? <span className="text-muted-foreground text-xs">{name}</span> : null}
                {sizes.map(([size, n]) => (
                  <Badge key={size} variant="secondary">
                    {size} {n}
                  </Badge>
                ))}
              </div>
            ))
          )}
          <Link href="/dashboard/labels" className="text-muted-foreground hover:text-foreground w-fit text-sm underline underline-offset-2">
            Open Labels
          </Link>
        </div>
      )}
      <FooterLink href="/dashboard/dispatch">Open Dispatch</FooterLink>
    </ChartCard>
  );
}
