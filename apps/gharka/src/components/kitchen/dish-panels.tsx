import { Badge } from "@foundry/ui/admin/badge";
import { Panel } from "@foundry/ui/admin/panel";
import { Progress } from "@foundry/ui/admin/progress";
import { ConsoleLink, type ConsoleSearch } from "@foundry/ui/admin/router";
import { TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import type { PlanBreakdown } from "../../lib/kitchen/service";
import { aed } from "./format";

export type RecipeLine = { ingredient: string; role: string; grams: number; kcal: number; share: number };

const MACRO_BAR = { protein: "bg-foreground", carbs: "bg-foreground/55", fat: "bg-foreground/25" } as const;
const MACRO_NAME = { protein: "Protein", carbs: "Carbs", fat: "Fat" } as const;

const Stat = ({ label, value, unit, big }: { label: string; value: string; unit?: string; big?: boolean }) => (
  <div className={`grid content-between gap-2 rounded-xl border bg-card p-4 ${big ? "col-span-2" : ""}`}>
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className={`font-mono tabular-nums ${big ? "text-4xl font-semibold tracking-tight" : "whitespace-nowrap text-lg font-medium"}`}>
      {value}
      {unit ? <span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span> : null}
    </dd>
  </div>
);

/** Calories large, then the macros and food cost, then how the calories split between protein, carbs and fat. */
export function NutritionCards({ b, size }: { b: PlanBreakdown; size: string }) {
  const t = b.totals;
  return (
    <section aria-label={`Nutrition at ${size}`} className="grid gap-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <Stat big label={`Calories, ${size}`} value={Math.round(t.kcal).toLocaleString("en-GB")} unit="kcal" />
        <Stat label="Protein" value={t.protein.toFixed(1)} unit="g" />
        <Stat label="Carbs" value={t.carbs.toFixed(1)} unit="g" />
        <Stat label="Fat" value={t.fat.toFixed(1)} unit="g" />
        <Stat label="Fibre" value={t.fibre.toFixed(1)} unit="g" />
        <Stat label="Food cost" value={aed(t.costAed)} />
      </dl>
      <div className="grid gap-3 rounded-xl border bg-card p-4">
        <p className="text-sm font-medium">Where the calories come from</p>
        <div role="img" aria-label={`Protein ${b.split.protein} percent, carbs ${b.split.carbs} percent, fat ${b.split.fat} percent`} className="flex h-2.5 overflow-hidden rounded-full bg-muted">
          {(Object.keys(MACRO_BAR) as (keyof typeof MACRO_BAR)[]).map((k) => (b.split[k] ? <span key={k} style={{ width: `${b.split[k]}%` }} className={`${MACRO_BAR[k]} first:rounded-l-full last:rounded-r-full`} /> : null))}
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {(Object.keys(MACRO_BAR) as (keyof typeof MACRO_BAR)[]).map((k) => (
            <li key={k} className="flex items-center gap-2">
              <span aria-hidden className={`size-2.5 rounded-sm ${MACRO_BAR[k]}`} />
              <span className="text-muted-foreground">{MACRO_NAME[k]}</span>
              <span className="font-mono tabular-nums">{b.split[k]}%</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** The recipe at one size. Its header bar carries the plan, the line count and the recipe actions, so they sit with the table. */
export function RecipeTable({ title, lines, sizeName, notOffered, actions }: { title: string; lines: RecipeLine[]; sizeName: string; notOffered?: boolean; actions?: ReactNode }) {
  const sum = (pick: (l: RecipeLine) => number) => lines.reduce((t, l) => t + pick(l), 0);
  return (
    <Panel flush>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          <span className="text-sm text-muted-foreground">
            {lines.length} {lines.length === 1 ? "ingredient" : "ingredients"} · {sizeName}
          </span>
          {notOffered ? <Badge variant="gray">Not offered</Badge> : null}
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
      <Table aria-label={title}>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">#</TableHead>
            <TableHead>Ingredient</TableHead>
            <TableHead>Role</TableHead>
            <TableHead className="text-right">Grams</TableHead>
            <TableHead className="text-right">kcal</TableHead>
            <TableHead className="text-right">Share</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.length === 0 ? (
            <TableRow data-table-empty>
              <TableCell colSpan={6}>
                <p className="py-6 text-center text-sm text-muted-foreground">No ingredients yet.</p>
              </TableCell>
            </TableRow>
          ) : (
            <>
              {lines.map((l, i) => (
                <TableRow key={`${l.ingredient}-${i}`}>
                  <TableCell className="w-10 text-muted-foreground tabular-nums">{i + 1}</TableCell>
                  <TableCell className="font-medium">{l.ingredient}</TableCell>
                  <TableCell>
                    <Badge variant="gray" contrast="low">
                      {l.role}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{l.grams ? `${l.grams} g` : <span className="text-(--warning,inherit)">0 g</span>}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{Math.round(l.kcal)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{l.share}%</TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-muted/40 font-medium">
                <TableCell />
                <TableCell>Total</TableCell>
                <TableCell />
                <TableCell className="text-right font-mono tabular-nums">{Math.round(sum((l) => l.grams) * 10) / 10} g</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{Math.round(sum((l) => l.kcal))}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{lines.some((l) => l.share) ? "100%" : "0%"}</TableCell>
              </TableRow>
            </>
          )}
        </TableBody>
      </Table>
    </Panel>
  );
}

export type CompareRow = { key: string; name: string; kcal: number | null; peerMedian: number | null; warned: boolean; selected: boolean };

/** Calories per plan for this dish at one size, so a plan whose recipe is off stands out. */
export function ComparePanel({ rows, sizeName, to }: { rows: CompareRow[]; sizeName: string; to: (planKey: string) => { to: string; search: ConsoleSearch } }) {
  const max = Math.max(1, ...rows.map((r) => r.kcal ?? 0));
  return (
    <Panel flush>
      <div className="border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Calories by plan</h2>
        <p className="text-sm text-muted-foreground">{sizeName} portion</p>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">Not on any plan yet.</p>
      ) : (
        <ul className="grid gap-1 p-2">
          {rows.map((r) => (
            <li key={r.key}>
              <ConsoleLink {...to(r.key)} aria-current={r.selected ? "true" : undefined} className={`grid gap-1.5 rounded-lg px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${r.selected ? "bg-muted" : ""}`}>
                <span className="flex items-center justify-between gap-2 text-sm">
                  <span className={`flex min-w-0 items-center gap-1.5 ${r.selected ? "font-semibold" : ""}`}>
                    <span className="truncate">{r.name}</span>
                    {r.warned ? <TriangleAlertIcon aria-label="Has warnings" className="size-3.5 shrink-0 text-(--warning,currentColor)" /> : null}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">{r.kcal === null ? "No recipe" : `${Math.round(r.kcal)} kcal`}</span>
                </span>
                <Progress value={r.kcal ?? 0} max={max} height={8} type={r.warned ? "warning" : r.selected ? "default" : "secondary"} aria-label={`${r.name} calories`} />
                {r.peerMedian ? <span className="text-xs text-muted-foreground">Usual for this meal: {Math.round(r.peerMedian)} kcal</span> : null}
              </ConsoleLink>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
