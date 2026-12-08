import { createFileRoute } from "@tanstack/react-router";
import { CalendarIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/menus/(index)/loading";
import { CategorySwitch } from "@/app/(dashboard)/dashboard/menus/category-switch";
import { MenuWeekRow } from "@/app/(dashboard)/dashboard/menus/menu-history-card";
import { NewWeekButton } from "@/app/(dashboard)/dashboard/menus/new-week-card";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { loadMenus } from "../../../lib/menus.fns";

export const Route = createFileRoute("/dashboard/menus/")({
  validateSearch: (search: Record<string, unknown>): { category?: string } => search as { category?: string },
  loaderDeps: ({ search }) => ({ category: search.category }),
  loader: ({ deps }) => loadMenus({ data: deps }),
  pendingComponent: Loading,
  component: function Menus() {
    const { categories, foodCategory, template, canEdit, currentId, upcomingId, weeks } = Route.useLoaderData();
    return (
      <PageShell>
        <PageHeader icon={CalendarIcon} title="Weekly Menus" subtitle="Monday-to-Sunday kitchen boards. Start a week, then fill and release it." />
        <CategorySwitch categories={categories} value={foodCategory} />
        <SectionCard
          title="Weeks"
          subtitle={canEdit ? "Open a week to fill it, release it, or change a live menu." : "Open a week to see what is on it."}
          action={canEdit ? <NewWeekButton key={foodCategory} foodCategory={foodCategory} template={template} takenWeekStarts={weeks.map((w) => w.weekStart)} /> : undefined}
        >
          {weeks.length === 0 ? (
            <p className="text-muted-foreground text-sm">No menus yet.{canEdit ? " Use New week to start one." : ""}</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {weeks.map((w) => (
                <MenuWeekRow key={w.publicId} week={w} highlight={w.publicId === currentId ? "current" : w.publicId === upcomingId ? "upcoming" : null} />
              ))}
            </ul>
          )}
        </SectionCard>
      </PageShell>
    );
  },
});
