import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import type { Part } from "@/components/dashboard/analytics/chart-math";
import { SegmentedBar } from "@/components/dashboard/analytics/charts";
import { getAppSettings } from "@/lib/settings";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { dayServiceSummary } from "@/lib/menu/daily-labels.service";
import { deliveryGroup } from "./delivery-groups";
import { FooterLink } from "./footer-link";
import { Badge } from "@/components/reui/badge";
import Link from "next/link";

const hourLabel = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`;

export async function ServiceCard({ today }: { today: string }) {
  const [{ rows, labelsByCategory }, settings, categories] = await Promise.all([dayServiceSummary(today), getAppSettings(), foodCategoryRef()]);
  const nameOf = new Map(categories.map((c) => [c.key, c.name]));
  const kitchen = [...labelsByCategory].map(([key, sizes]) => ({ key, name: nameOf.get(key) ?? key, sizes: [...sizes].sort((a, b) => b[1] - a[1]) }));
  const scheduled = rows.filter((r) => deliveryGroup(r) === "scheduled");
  const delivered = scheduled.filter((r) => r.status === "Delivered").length;
  const count = (g: string) => rows.filter((r) => deliveryGroup(r) === g).length;

  return (
    <ChartCard title="Today's service" subtitle={`Order cutoff ${hourLabel(settings.cutoffHour)} the evening before`}>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">No deliveries today.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-medium tracking-tight tabular-nums">
              {delivered}/{scheduled.length}
            </span>
            <span className="text-muted-foreground text-sm">delivered of scheduled</span>
          </div>
          <SegmentedBar
            withList
            parts={([
              { label: "Delivered", value: delivered, tone: "success" },
              { label: "On the way", value: scheduled.length - delivered, tone: "c2" },
              { label: "On hold", value: count("skipped"), tone: "warning" },
              { label: "Paused", value: count("paused"), tone: "c4" },
              { label: "Cancelled", value: count("cancelled"), tone: "destructive" },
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
