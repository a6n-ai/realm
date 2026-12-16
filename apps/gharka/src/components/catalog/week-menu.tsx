import emptyPlate from "../../assets/plates/empty.webp";
import { useState } from "react";
import { addDays, isDeliveryDay, startWindow, toIso } from "../../lib/plan-builder";
import { publicMenuFn, publicRulesFn } from "../../lib/kitchen/public.fns";
import type { BusinessRules } from "../../lib/rules";
import { planListFn } from "../../lib/catalog/public.fns";
import { planCards } from "../../lib/home-plans";
import { type Dish, PHOTOS, PLANS } from "../home/content";
import { DateTile, DietMark, MenuDishCard, Pill } from "../home/parts";

function mondayOf(now: number, rules: BusinessRules) {
  const { today } = startWindow(new Date(now), rules);
  return addDays(today, -((today.getUTCDay() + 6) % 7));
}

/** The seven days from this week's Monday, for the public page. */
export async function loadWeekMenu() {
  const now = Date.now();
  const rules = await publicRulesFn();
  const dates = Array.from({ length: 7 }, (_, i) => addDays(mondayOf(now, rules), i)).filter((d) => isDeliveryDay(d, rules)).map(toIso);
  const [menus, rows] = await Promise.all([Promise.all(dates.map((date) => publicMenuFn({ data: { date } }))), planListFn().catch(() => [])]);
  // Only what the pills need; the written-in plans stand in when the catalogue cannot be read.
  const plans = planCards(rows, PLANS, "").map(({ key, name }) => ({ key, name }));
  return { now, rules, plans, days: Object.fromEntries(dates.map((d, i) => [d, menus[i]])) };
}

export function WeekMenu({ now, days, rules, plans }: Awaited<ReturnType<typeof loadWeekMenu>>) {
  const { today } = startWindow(new Date(now), rules);
  const week = Array.from({ length: 7 }, (_, i) => addDays(mondayOf(now, rules), i));
  const todayIndex = week.findIndex((d) => toIso(d) === toIso(today));

  const [plan, setPlan] = useState(() => (plans.find((p) => p.key === "balanced") ?? plans[0]).key);
  // Today, or the delivery day before it; the first one of the week when none came yet.
  const open = week.map((d) => isDeliveryDay(d, rules));
  const [day, setDay] = useState(() => Math.max(open.lastIndexOf(true, todayIndex), open.indexOf(true), 0));
  const planName = plans.find((p) => p.key === plan)?.name;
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
      return { meal: s.label, dishes };
    })
    .filter((s) => s.dishes.length);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex max-w-full gap-3 overflow-x-auto p-0.5" role="group" aria-label="Plan">
          {plans.map((p) => (
            <Pill key={p.key} selected={plan === p.key} onClick={() => setPlan(p.key)}>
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
          Day {menu?.cycleDay} of the {menu?.cycleDays}-day cycle · {planName} · calories for one serving
        </p>
      </div>
      {sections.length === 0 && <p className="type-body text-muted-foreground">This day’s menu is not out yet. Check back soon.</p>}
      {sections.map((s) => (
        <section key={s.meal} className="flex flex-col gap-1">
          <h2 className="flex flex-wrap items-end gap-x-3">
            <span className="type-h2 font-bold">{s.meal}</span>
            <span className="type-body-s text-muted-foreground">
              {s.dishes.length} options
            </span>
          </h2>
          <ul className="grid grid-cols-2 gap-x-3 sm:gap-x-6 lg:grid-cols-4">
            {s.dishes.map((d) => (
              <MenuDishCard key={d.name} dish={d} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
