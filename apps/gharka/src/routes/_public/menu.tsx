import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import emptyPlate from "../../assets/plates/empty.webp";
import { type Dish, FROM_PRICE, MEALS, MENU_DAY, PLANS, type PlanId } from "../../components/home/content";
import { DateTile, DietMark, MenuDishCard, Pill, SplitTitle } from "../../components/home/parts";
import { addDays, isDeliveryDay, startWindow, toIso } from "../../lib/plan-builder";
import { pageHead } from "../../lib/site";
import { publicMenuFn, publicRulesFn } from "../../lib/kitchen/public.fns";
import type { BusinessRules } from "../../lib/rules";
import { getSiteUrls } from "../../lib/site.fns";

// Photos exist only for the Figma dishes; every other dish shows the faded empty plate.
const PHOTOS = new Map(MENU_DAY.flatMap((s) => s.dishes).filter((d) => !d.placeholder).map((d) => [d.name.toLowerCase(), d.plate]));

function mondayOf(now: number, rules: BusinessRules) {
  const { today } = startWindow(new Date(now), rules);
  return addDays(today, -((today.getUTCDay() + 6) % 7));
}

const DESCRIPTION = "This week’s Ghar Ka menu: four choices at each of five meals, cooked fresh every morning.";

function Menu() {
  const { now, days, rules } = Route.useLoaderData();
  const { today } = startWindow(new Date(now), rules);
  const week = Array.from({ length: 7 }, (_, i) => addDays(mondayOf(now, rules), i));
  const todayIndex = week.findIndex((d) => toIso(d) === toIso(today));

  const [plan, setPlan] = useState<PlanId>("balanced");
  // Today, or the delivery day before it; the first one of the week when none came yet.
  const open = week.map((d) => isDeliveryDay(d, rules));
  const [day, setDay] = useState(() => Math.max(open.lastIndexOf(true, todayIndex), open.indexOf(true), 0));
  const planName = PLANS.find((p) => p.id === plan)?.name;
  const menu = days[toIso(week[day])];
  // A dish shows only under the plans the kitchen offers it to (Vegetarian never gets egg or meat).
  const sections = (menu?.slots ?? [])
    .map((s) => {
      const dishes: Dish[] = s.dishes
        .filter((d) => d.byPlan[plan])
        .map((d) => {
          const photo = PHOTOS.get(d.name.toLowerCase());
          const t = d.byPlan[plan];
          return { name: d.name, cuisine: d.region ?? "", veg: d.veg, kcal: Math.round(t.kcal), protein: Math.round(t.protein), plate: photo ?? emptyPlate, placeholder: !photo };
        });
      return { meal: s.label, dishes, photosToCome: dishes.every((d) => d.placeholder) };
    })
    .filter((s) => s.dishes.length);

  return (
    <main data-page="public-menu" className="mx-auto flex w-full max-w-[90rem] flex-col gap-9 px-5 pt-6 pb-16 sm:px-8 xl:px-20">
      <SplitTitle as="h1" inline lead="This week’s" rest="menu" />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-3" role="group" aria-label="Plan">
          {PLANS.map((p) => (
            <Pill key={p.id} selected={plan === p.id} onClick={() => setPlan(p.id)}>
              {p.name}
            </Pill>
          ))}
        </div>
        <div className="flex gap-5 type-body-s text-muted-foreground">
          <span className="flex items-center gap-2">
            <DietMark veg /> Vegetarian
          </span>
          <span className="flex items-center gap-2">
            <DietMark veg={false} /> Non-vegetarian
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-3.5">
        <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 sm:mx-0 sm:px-0" role="group" aria-label="Day">
          {week.map((d, i) => (
            <DateTile key={toIso(d)} date={d} selected={day === i} disabled={!isDeliveryDay(d, rules)} onClick={() => setDay(i)} />
          ))}
        </div>
        <p className="type-caption text-muted-foreground">
          Day {menu?.cycleDay} of the {menu?.cycleDays}-day cycle · {planName}, Medium portion
        </p>
      </div>
      {sections.length === 0 && <p className="type-body text-muted-foreground">This day’s menu is not out yet. Check back soon.</p>}
      {sections.map((s) => (
        <section key={s.meal} className="flex flex-col gap-1">
          <h2 className="flex flex-wrap items-end gap-x-3">
            <span className="type-h2 font-bold">{s.meal}</span>
            <span className="type-body-s text-muted-foreground">
              {s.dishes.length} options{s.photosToCome && " · photos to come"}
            </span>
          </h2>
          <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-4">
            {s.dishes.map((d) => (
              <MenuDishCard key={d.name} dish={d} />
            ))}
          </ul>
        </section>
      ))}
      <section className="flex flex-col items-start justify-between gap-5 rounded-[1.75rem] bg-brand px-6 py-8 sm:flex-row sm:items-center sm:px-10">
        <div className="flex flex-col gap-1">
          <h2 className="type-h3 font-semibold text-cream">Hungry yet?</h2>
          <p className="type-body-s text-on-dark-soft">
            {MEALS}, from AED {FROM_PRICE}.
          </p>
        </div>
        <Link to="/plan" className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full bg-cream px-6 text-ink hover:bg-cream/90")}>
          Build your plan
        </Link>
      </section>
    </main>
  );
}

export const Route = createFileRoute("/_public/menu")({
  loader: async () => {
    const now = Date.now();
    const rules = await publicRulesFn();
    const dates = Array.from({ length: 7 }, (_, i) => addDays(mondayOf(now, rules), i)).filter((d) => isDeliveryDay(d, rules)).map(toIso);
    const [urls, menus] = await Promise.all([getSiteUrls(), Promise.all(dates.map((date) => publicMenuFn({ data: { date } })))]);
    return { ...urls, now, rules, days: Object.fromEntries(dates.map((d, i) => [d, menus[i]])) };
  },
  head: ({ loaderData }) =>
    loaderData ? pageHead({ title: "This week’s menu - Gharka", description: DESCRIPTION, path: "/menu", publicUrl: loaderData.publicUrl }) : {},
  component: Menu,
});
