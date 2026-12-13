import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Choice, Field } from "../../../../components/customers/forms";
import { Panel } from "@foundry/ui/admin/panel";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { errorText } from "../../../../lib/error-copy";
import type { Strategy } from "../../../../lib/owners/assign";
import { ownerRulesFn, removeRuleFn, saveRuleFn } from "../../../../lib/owners/owners.fns";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../components/page/paging";
import type { Rule, Staff } from "../../../../lib/owners/service";

export const Route = createFileRoute("/app/staff/settings/owner-assignment")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "how"),
  loader: () => ownerRulesFn(),
  pendingComponent: () => (
    <div className="grid gap-2">
      {/* The settings page already pads its content; the toolbar pads itself too. */}
      <div className="-mx-4">
        <ListToolbar placeholder="Search owner rules" />
      </div>
      <ListSkeleton />
    </div>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: OwnerAssignmentPage,
});

const STRATEGY_LABEL: Record<Strategy, string> = { creator: "Whoever creates it", round_robin: "Take turns", percentage: "By share" };

type Scope = { scope: string; label: string; fallback: string };

function OwnerAssignmentPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [editing, setEditing] = useState<Scope | null>(null);
  const search = Route.useSearch();
  const rules = new Map(data?.rules.map((r) => [r.scope, r]));
  const names = new Map(data?.staff.map((s) => [s.id, s.name]));
  const scopes: Scope[] = [
    { scope: "inquiry", label: "New leads", fallback: STRATEGY_LABEL.creator },
    ...(data?.sources ?? []).filter((s) => s.active || rules.has(`inquiry:${s.key}`)).map((s) => ({ scope: `inquiry:${s.key}`, label: `Leads from ${s.name}`, fallback: "Same as new leads" })),
    { scope: "order", label: "New orders", fallback: STRATEGY_LABEL.creator },
  ];
  const people = (rule?: Rule) => {
    if (!rule || rule.strategy === "creator") return "—";
    const total = rule.members.reduce((sum, m) => sum + m.weight, 0);
    return rule.members
      .map((m) => `${names.get(m.userId) ?? "Removed member"}${rule.strategy === "percentage" ? ` ${Math.round((m.weight / total) * 100)}%` : ""}`)
      .join(", ");
  };
  const paged = usePaged(
    filterRows(scopes, search, (s) => [s.label, rules.get(s.scope) ? STRATEGY_LABEL[rules.get(s.scope)!.strategy] : s.fallback, people(rules.get(s.scope))], {
      how: (s, v) => (rules.get(s.scope)?.strategy ?? "none") === v,
    }),
  );
  if (!data) return <DeniedState />;
  const remove = async (scope: string) => {
    try {
      await removeRuleFn({ data: { scope } });
      await router.invalidate();
      toast.success("Rule removed");
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  return (
    <>
    <section aria-label="Owner assignment" className="grid gap-2">
      <p className="max-w-prose text-sm text-muted-foreground">
        Who a new lead or order belongs to. A rule for one source wins over the rule for all leads. An order made from a lead keeps the lead's owner.
      </p>
      <div className="-mx-4">
        <ListToolbar
          placeholder="Search owner rules"
          facets={[{ key: "how", label: "How", options: [...(Object.keys(STRATEGY_LABEL) as Strategy[]).map((s) => ({ value: s, label: STRATEGY_LABEL[s] })), { value: "none", label: "No rule of its own" }] }]}
        />
      </div>
      <Panel flush>
        <ResourceTable
          label="Owner assignment"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(s) => s.scope}
          rowLabel={(s) => s.label}
          menu={(s) => [
            { label: "Edit", onSelect: () => setEditing(s), hidden: !data.canUpdate },
            { label: "Remove rule", onSelect: () => void remove(s.scope), hidden: !data.canUpdate || !rules.has(s.scope) },
          ]}
          empty="No rule matches that search."
          columns={[
            { header: "Applies to", kind: "name", cell: (s) => s.label },
            { header: "How", cell: (s) => (rules.get(s.scope) ? STRATEGY_LABEL[rules.get(s.scope)!.strategy] : <span className="text-muted-foreground">{s.fallback}</span>) },
            { header: "People", secondary: true, cell: (s) => people(rules.get(s.scope)) },
          ]}
        />
      </Panel>
      <div className="-mx-4 empty:hidden">
        <Pager page={paged.page} pages={paged.pages} />
      </div>
    </section>
      {editing ? <RuleDialog scope={editing} rule={rules.get(editing.scope)} staff={data.staff} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function RuleDialog({ scope, rule, staff, onClose }: { scope: Scope; rule?: Rule; staff: Staff[]; onClose: () => void }) {
  const router = useRouter();
  const [strategy, setStrategy] = useState<Strategy>(rule?.strategy ?? "round_robin");
  // A person is in the pool when they have a weight.
  const [weights, setWeights] = useState<Record<string, string>>(() => Object.fromEntries((rule?.members ?? []).map((m) => [m.userId, String(m.weight)])));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const toggle = (id: string, on: boolean) => {
    const next = { ...weights };
    if (on) next[id] = "1";
    else delete next[id];
    setWeights(next);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    // Only people who are still staff are offered, so only they are saved.
    const members = strategy === "creator" ? [] : staff.filter((s) => s.id in weights).map((s) => ({ userId: s.id, weight: Number(weights[s.id]) || 1 }));
    if (strategy !== "creator" && !members.length) return setError("Pick at least one person.");
    setPending(true);
    try {
      const res = await saveRuleFn({ data: { scope: scope.scope, strategy, members } });
      if (!res.ok) return setError(errorText(new Error(res.code)));
      toast.success("Rule saved");
      await router.invalidate();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={scope.label} description="Applies to new records only.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="own-strategy" label="Owner">
          <Choice id="own-strategy" value={strategy} options={(Object.keys(STRATEGY_LABEL) as Strategy[]).map((s) => ({ value: s, label: STRATEGY_LABEL[s] }))} onChange={(v) => v && setStrategy(v as Strategy)} placeholder="Pick one" />
        </Field>
        {strategy === "creator" ? null : (
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">People{strategy === "percentage" ? " and their share" : ""}</legend>
            {staff.map((s) => (
              <div key={s.id} className="flex min-h-9 items-center gap-3">
                <Label className="flex flex-1 items-center gap-2 text-sm font-normal">
                  <Checkbox checked={s.id in weights} onCheckedChange={(v) => toggle(s.id, v === true)} /> {s.name}
                </Label>
                {strategy === "percentage" && s.id in weights ? (
                  <Input className="w-20" type="number" inputMode="numeric" min={1} max={100} aria-label={`Share for ${s.name}`} value={weights[s.id]} onChange={(e) => setWeights({ ...weights, [s.id]: e.target.value })} />
                ) : null}
              </div>
            ))}
          </fieldset>
        )}
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            Save rule
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
