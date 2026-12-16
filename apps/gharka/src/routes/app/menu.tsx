import { cn } from "@foundry/ui/cn";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { DishThumb } from "../../components/catalog/pictures";
import { CARD, DietMark, PAGE, Pill } from "../../components/home/parts";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { getShell } from "../../lib/auth/shell.fns";
import type { CustomerWeek } from "../../lib/menu/service";
import { formatDay, fromIso } from "../../lib/plan-builder";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn, myWeekMenuFn } from "../../lib/subscribe/me.fns";
import { MenuPending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/menu")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (!shell) throw redirect({ to: "/app/login", search: { redirect: "/app/menu" } });
    if (shell.organization) throw redirect({ to: "/app/staff" });
  },
  loader: async () => {
    const [me, urls, week] = await Promise.all([meFn(), getSiteUrls(), myWeekMenuFn()]);
    return { me, ...urls, week: week && "days" in week ? week : null };
  },
  // Opens from the cache; a save or a refresh reloads it.
  staleTime: 300_000,
  head: () => ({ meta: [{ title: "This week\u2019s menu - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: MenuPending,
  component: AppMenuPage,
});

function AppMenuPage() {
  const { me, publicUrl, week } = Route.useLoaderData();
  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="menu">
      <main data-page="app-menu" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
          <h1 className="type-h2 font-bold">This week&apos;s menu</h1>
          {week?.days.length ? <Week week={week} /> : <p className={cn(CARD, "p-6 type-body text-muted-foreground")}>This week&apos;s menu is not out yet. You can still pause or move your days.</p>}
        </div>
      </main>
    </CustomerShell>
  );
}

function Week({ week }: { week: CustomerWeek }) {
  // Today, or the next delivery day; the last one once the week is over.
  const [at, setAt] = useState(() => week.days.find((d) => d.date >= week.today)?.date ?? week.days.at(-1)!.date);
  const day = week.days.find((d) => d.date === at) ?? week.days[0]!;
  return (
    <>
      <div className="flex gap-2 overflow-x-auto p-0.5" role="group" aria-label="Day">
        {week.days.map((d) => (
          <Pill key={d.date} selected={d.date === day.date} onClick={() => setAt(d.date)}>
            {formatDay(fromIso(d.date))}
          </Pill>
        ))}
      </div>
      {day.meals.length ? (
        day.meals.map((meal) => (
          <section key={meal.key} aria-label={meal.label} className={cn(CARD, "flex flex-col gap-3 p-4")}>
            <h2 className="type-caption font-semibold uppercase text-muted-foreground">{meal.label}</h2>
            <ul className="flex flex-col divide-y divide-border">
              {meal.dishes.map((dish) => (
                <li key={dish.dishId} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <DishThumb name={dish.name} image={dish.image} />
                  <span className="min-w-0 flex-1 type-body font-semibold">{dish.name}</span>
                  <DietMark veg={dish.veg} />
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className={cn(CARD, "p-6 type-body text-muted-foreground")}>Nothing on your plan this day.</p>
      )}
    </>
  );
}
