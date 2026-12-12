import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { confirmAction, runAction } from "@foundry/ui/admin/run-action";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ChefHatIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { AddDishDialog, MENU_ERRORS } from "../../../../components/kitchen/add-dish-dialog";
import { DateNav } from "../../../../components/kitchen/date-nav";
import { VegMark } from "../../../../components/kitchen/format";
import { TAB_LINK } from "../../../../components/link-class";
import { EmptyState } from "../../../../components/page/empty-state";
import { Panel } from "@foundry/ui/admin/panel";
import { errorText } from "../../../../lib/error-copy";
import { kitchenSettingsFn } from "../../../../lib/meal-times/meal-times.fns";
import { kitchenSearch } from "../../../../lib/kitchen/schemas";
import { fillWeekFn, menuWeekFn, releaseWeekFn, removeMenuItemFn, setDefaultMenuItemFn } from "../../../../lib/menu/menu.fns";
import type { MenuItemRow, Missing, Week } from "../../../../lib/menu/service";
import { formatDay, fromIso, mondayOf } from "../../../../lib/plan-builder";

export const Route = createFileRoute("/app/staff/kitchen/")({
  validateSearch: kitchenSearch,
  loaderDeps: ({ search }) => ({ weekStart: search.date && mondayOf(search.date) }),
  loader: async ({ deps }) => {
    const [menu, kitchen] = await Promise.all([menuWeekFn({ data: deps }), kitchenSettingsFn()]);
    return menu && kitchen && { ...menu, cycleDays: kitchen.settings.menuCycleDays };
  },
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: WeekPage,
});

const TO = "/app/staff/kitchen";
const tabDay = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" });
const day = (date: string) => formatDay(fromIso(date));

function WeekPage() {
  const data = Route.useLoaderData();
  const { date } = Route.useSearch();
  if (!data) return <DeniedState />;
  // Keyed by week, so a refusal or an open dialog never carries over to another one.
  return <WeekView key={data.week.weekStart} week={data.week} canEdit={data.canEdit} cycleDays={data.cycleDays} date={date} />;
}

function WeekView({ week, canEdit, cycleDays, date }: { week: Week; canEdit: boolean; cycleDays: number; date?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [adding, setAdding] = useState(false);
  const [replacing, setReplacing] = useState<MenuItemRow | null>(null);
  const [releasing, setReleasing] = useState(false);
  const [removing, setRemoving] = useState<MenuItemRow | null>(null);
  const selected = date ?? week.today;
  const shown = week.days.find((d) => d.date === selected) ?? week.days[0];

  // Fill and release keep their refusal on the page, beside the list of what is missing.
  async function act(action: () => Promise<{ ok: true } | { ok: false; code: string }>, success: string) {
    setError(null);
    setPending(true);
    try {
      const res = await action();
      if (res.ok) toast.success(success);
      else setError(MENU_ERRORS[res.code] ?? errorText(new Error(res.code)));
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }
  const itemAction = (action: () => Promise<unknown>, success: string) => void runAction(action, success, () => router.invalidate(), errorText);
  const data = { weekStart: week.weekStart };
  const noDishes = week.categories.length === 0;
  const remove = (id: string) => () => removeMenuItemFn({ data: { id } });

  return (
    <div className="grid grid-cols-1 gap-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4">
        <DateNav to={TO} date={shown.date} step={7} noun="week" currentLabel="This week" />
        <div className="flex items-center gap-2">
          <Badge variant={week.status === "released" ? "secondary" : "outline"}>{week.status === "released" ? "Released" : week.status === "draft" ? "Draft" : "Not filled"}</Badge>
          {canEdit && week.status === "draft" ? (
            <Button disabled={pending} onClick={() => setReleasing(true)}>
              Release week
            </Button>
          ) : null}
        </div>
      </div>
      <p className="px-4 text-sm text-muted-foreground">
        Week of {day(week.weekStart)} to {day(week.days[6].date)}
      </p>
      {/* The list of gaps is live, so its refusal goes once the last gap is filled. */}
      {error && (week.missing.length || error !== MENU_ERRORS.incomplete) ? (
        <div className="px-4">
          <FormError error={error} />
        </div>
      ) : null}
      {week.missing.length ? <Gaps missing={week.missing} released={week.status === "released"} /> : null}

      {week.status === null ? (
        <Panel>
          <EmptyState
            icon={ChefHatIcon}
            title={noDishes ? "No dishes yet" : "This week is not filled"}
            description={noDishes ? "Import the workbook or add dishes in the catalog first." : `Fill it from the ${cycleDays}-day cycle, then change dishes and release it.`}
            action={
              canEdit && !noDishes ? (
                <Button disabled={pending} onClick={() => void act(() => fillWeekFn({ data }), "Week filled")}>
                  Fill week
                </Button>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <>
          <nav aria-label="Day" className="flex gap-1 overflow-x-auto px-4">
            {week.days.map((d) => (
              <ConsoleLink key={d.date} to={TO} search={{ date: d.date }} data-active={d.date === shown.date} aria-current={d.date === shown.date ? "page" : undefined} className={TAB_LINK}>
                {tabDay.format(fromIso(d.date))}
              </ConsoleLink>
            ))}
          </nav>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              {day(shown.date)}
              {shown.delivery ? null : <Badge variant="outline">No delivery</Badge>}
            </h2>
            {canEdit ? (
              <Button size="sm" variant="outline" onClick={() => setAdding(true)} prefix={<PlusIcon />}>
                Add dish
              </Button>
            ) : null}
          </div>
          {shown.items.length === 0 ? (
            <Panel>
              <EmptyState icon={ChefHatIcon} title="No dishes on this day" />
            </Panel>
          ) : (
            week.categories.map((c) => {
              const items = shown.items.filter((i) => i.category === c.key);
              if (!items.length) return null;
              return (
                <section key={c.key} aria-labelledby={`meal-${c.key}`} className="grid grid-cols-1 gap-2">
                  <h3 id={`meal-${c.key}`} className="px-4 text-sm font-medium">
                    {c.label} <span className="font-normal text-muted-foreground">· {items.length} dishes</span>
                  </h3>
                  <Panel>
                    <ResourceTable
                      label={`${c.label} on ${day(shown.date)}`}
                      rows={items}
                      rowKey={(i) => i.id}
                      rowLabel={(i) => i.name}
                      rowHref={(i) => ({ to: "/app/staff/kitchen/dishes/$code", params: { code: i.code }, search: { tier: "M", date: shown.date } })}
                      menu={(i) => [
                        { label: "Make default", hidden: !canEdit || i.isDefault, onSelect: () => itemAction(() => setDefaultMenuItemFn({ data: { id: i.id } }), "Default changed") },
                        { label: "Change dish", hidden: !canEdit, onSelect: () => setReplacing(i) },
                        { label: "Remove from day", hidden: !canEdit, destructive: true, onSelect: () => (week.status === "released" ? setRemoving(i) : itemAction(remove(i.id), "Dish removed")) },
                      ]}
                      empty="No dishes."
                      columns={[
                        {
                          header: "Dish",
                          kind: "name",
                          cell: (i) => (
                            <span className="flex flex-wrap items-center gap-2 whitespace-normal">
                              <VegMark veg={i.veg} />
                              <span>{i.name}</span>
                              {i.isDefault ? <Badge variant="secondary">Default</Badge> : null}
                              {i.active ? null : <Badge variant="outline">Retired</Badge>}
                            </span>
                          ),
                        },
                        { header: "Plans", secondary: true, cell: (i) => <span className="text-muted-foreground capitalize">{i.planKeys.map((k) => k.replace(/[-_]/g, " ")).join(", ") || "—"}</span> },
                      ]}
                    />
                  </Panel>
                </section>
              );
            })
          )}
          {adding || replacing ? (
            <AddDishDialog
              key={replacing?.id ?? "add"}
              date={shown.date}
              categories={week.categories}
              onMenu={new Set(shown.items.map((i) => i.dishId))}
              replacing={replacing ?? undefined}
              description={replacing && week.status === "released" ? "This week is released, so the day list changes at once." : undefined}
              onClose={() => {
                setAdding(false);
                setReplacing(null);
              }}
            />
          ) : null}
        </>
      )}
      {releasing ? (
        <ConfirmDialog
          open
          onOpenChange={setReleasing}
          title="Release this week?"
          description="A released week cannot be taken back to draft. The kitchen cooks from it."
          confirmLabel="Release week"
          destructive={false}
          // `act` keeps a refusal on the page, beside the list of what is missing.
          onConfirm={() => act(() => releaseWeekFn({ data }), "Week released")}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setRemoving(null)}
          title={`Remove ${removing.name} from ${day(shown.date)}?`}
          description="This week is released, so the day list changes at once."
          confirmLabel="Remove dish"
          onConfirm={() => confirmAction(remove(removing.id), "Dish removed", () => router.invalidate(), errorText)}
        />
      ) : null}
    </div>
  );
}

/** One line per date and meal, naming the plans left without a dish. */
function Gaps({ missing, released }: { missing: Missing[]; released: boolean }) {
  const lines = new Map<string, string[]>();
  for (const m of missing) {
    const key = `${day(m.date)}, ${m.categoryLabel}`;
    lines.set(key, [...(lines.get(key) ?? []), m.planName]);
  }
  return (
    <section aria-label="Meals without a dish" className="mx-4 grid gap-2 rounded-xl border bg-card p-4 text-sm">
      <p className="font-medium text-warn">{released ? "These meals have no dish, so orders on them are not served." : "This week cannot be released: these meals have no dish."}</p>
      <ul className="grid gap-1">
        {[...lines].map(([where, plans]) => (
          <li key={where}>
            {where}: no dish for {plans.join(", ")}
          </li>
        ))}
      </ul>
    </section>
  );
}
