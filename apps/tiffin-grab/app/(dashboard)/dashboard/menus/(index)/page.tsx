import { Suspense } from "react";
import { CalendarIcon } from "lucide-react";
import { can, requirePagePermission } from "@/lib/auth/guards";
import { menuService } from "@/lib/menu/menu.service";
import { getAppSettings } from "@/lib/settings";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { MenuWeekRow, MenuWeekRowsSkeleton } from "../menu-history-card";
import { NewWeekButton } from "../new-week-card";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { CategorySwitch } from "../category-switch";
import { addDaysIso, todayInZone } from "@foundry/commons/util/dates";
import { requestNow } from "@/lib/dates/request-now";

/**
 * Index only: pick a week, or start one. Building a week happens at
 * /dashboard/menus/[week] — the grid needs the full width, and a chooser and a workspace
 * are two different jobs that were fighting for the same screen.
 */
export default function MenusPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  return (
    <PageShell>
      <PageHeader
        icon={CalendarIcon}
        title="Weekly Menus"
        subtitle="Monday-to-Sunday kitchen boards. Start a week, then fill and release it."
      />
      <Suspense
        fallback={
          <SectionCard title="Weeks" subtitle="Open a week to fill it, release it, or change a live menu.">
            <MenuWeekRowsSkeleton />
          </SectionCard>
        }
      >
        <MenusData searchParams={searchParams} />
      </Suspense>
    </PageShell>
  );
}

async function MenusData({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  await requirePagePermission({ menu: ["read"] });
  const { category } = await searchParams;
  const categories = (await foodCategoryRef()).map((c) => (c.active ? c : { ...c, name: `${c.name} (off)` }));
  const current = categories.find((c) => c.key === category) ?? categories.find((c) => c.key === "tiffin") ?? categories[0];
  const foodCategory = current?.key ?? "tiffin";
  const template = current?.template ?? "tiffin";
  const canEdit = await can({ menu: ["write"] });

  const [appSettings, weeks] = await Promise.all([
    getAppSettings(),
    menuService.listWeekMenus(foodCategory),
  ]);

  const today = todayInZone(appSettings.timezone, requestNow());
  const currentId = weeks.find((w) => w.weekStart <= today && today <= addDaysIso(w.weekStart, 6))?.publicId;
  const futureStarts = weeks.filter((w) => w.weekStart > today).map((w) => w.weekStart).sort();
  const upcomingId = futureStarts.length ? weeks.find((w) => w.weekStart === futureStarts[0])?.publicId : undefined;

  // This week and the next come first; the rest follow newest first, as the service returns them.
  const pinned = [currentId, upcomingId].filter(Boolean) as string[];
  const ordered = [...weeks.filter((w) => pinned.includes(w.publicId)).sort((a, b) => a.weekStart.localeCompare(b.weekStart)), ...weeks.filter((w) => !pinned.includes(w.publicId))];

  return (
    <>
    <CategorySwitch categories={categories} value={foodCategory} />
    <SectionCard
      title="Weeks"
      subtitle={canEdit ? "Open a week to fill it, release it, or change a live menu." : "Open a week to see what is on it."}
      action={canEdit ? <NewWeekButton foodCategory={foodCategory} template={template} takenWeekStarts={weeks.map((w) => w.weekStart)} /> : undefined}
    >
      {weeks.length === 0 ? (
        <p className="text-muted-foreground text-sm">No menus yet.{canEdit ? " Use New week to start one." : ""}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {ordered.map((w) => (
            <MenuWeekRow key={w.publicId} week={w} highlight={w.publicId === currentId ? "current" : w.publicId === upcomingId ? "upcoming" : null} />
          ))}
        </ul>
      )}
    </SectionCard>
    </>
  );
}
