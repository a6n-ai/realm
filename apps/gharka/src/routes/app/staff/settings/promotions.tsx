import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { MegaphoneIcon, PencilIcon, PlusIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { Toggle } from "@foundry/ui/admin/toggle";
import { runAction } from "@foundry/ui/admin/run-action";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../components/page/paging";
import { ActionButton } from "../../../../components/page/row-actions";
import { ImageField } from "../../../../components/files/image-field";
import { errorText } from "../../../../lib/error-copy";
import { formatDay, fromIso } from "../../../../lib/plan-builder";
import type { PromotionStatus } from "../../../../lib/promotions/live";
import { promotionsFn, savePromotionFn, setPromotionActiveFn } from "../../../../lib/promotions/promotions.fns";
import { PROMO_PLACEMENTS, type PromoPlacement } from "../../../../lib/promotions/schemas";
import type { PromotionRow } from "../../../../lib/promotions/service";

export const Route = createFileRoute("/app/staff/settings/promotions")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "status", "placement"),
  loader: () => promotionsFn(),
  pendingComponent: () => (
    <>
      <Head />
      <ListToolbar placeholder="Search promotions" />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: PromotionsPage,
});

// Same four places as TiffinGrab's promotions.
const PLACEMENTS: Record<PromoPlacement, { short: string; label: string; hint: string }> = {
  bar: { short: "Bar", label: "Promo bar", hint: "A strip above the header on every public page. Highest priority wins." },
  popup: { short: "Popup", label: "Popup", hint: "Opens once per visitor on the public site. Highest priority wins." },
  sticker: { short: "Sticker", label: "Hero sticker", hint: "A round sticker on the home page hero: the headline. Highest priority wins." },
  section: { short: "Section", label: "Offer card", hint: "A card in the home page offers row. Every live one shows, highest priority first." },
};
const STATUS_LABEL: Record<PromotionStatus, string> = { live: "Live", scheduled: "Scheduled", ended: "Ended", off: "Off" };

type Row = PromotionRow & { status: PromotionStatus };
type Data = NonNullable<ReturnType<typeof Route.useLoaderData>>;

const day = (iso: string) => formatDay(fromIso(iso));
const datesText = (p: Row) =>
  p.startsOn && p.endsOn ? `${day(p.startsOn)} – ${day(p.endsOn)}` : p.startsOn ? `From ${day(p.startsOn)}` : p.endsOn ? `Now to ${day(p.endsOn)}` : "Always";

function StatusPill({ status }: { status: PromotionStatus }) {
  if (status === "live")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ok">
        <span aria-hidden className="size-1.5 rounded-full bg-ok" />
        Live
      </span>
    );
  return (
    <Badge variant="outline" className="font-normal [--ui-badge-tone:var(--muted-foreground)]">
      {STATUS_LABEL[status]}
    </Badge>
  );
}

function Head({ action }: { action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-start gap-3">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <MegaphoneIcon className="size-5" />
        </span>
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Promotions</h1>
          <p className="text-sm text-muted-foreground">Promo bar, hero sticker, popup and offer cards on the public site.</p>
        </div>
      </div>
      {action}
    </div>
  );
}

const placesText = (p: Row) => p.placements.map((x) => PLACEMENTS[x].short).join(", ");

function ActiveToggle({ p }: { p: Row }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function flip(on: boolean) {
    setPending(true);
    await runAction(() => setPromotionActiveFn({ data: { id: p.id, active: on } }), on ? "Promotion switched on" : "Promotion switched off", () => router.invalidate(), errorText);
    setPending(false);
  }
  return <Toggle aria-label={`${p.active ? "Switch off" : "Switch on"} ${p.title}`} checked={p.active} disabled={pending} onCheckedChange={(on) => void flip(on)} />;
}

function PromotionsPage() {
  const data = Route.useLoaderData();
  const [editing, setEditing] = useState<{ promotion?: Row } | null>(null);
  const search = Route.useSearch();
  const paged = usePaged(
    filterRows(data?.rows ?? [], search, (p) => [p.title, p.blurb, p.code], {
      status: (p, v) => p.status === v,
      placement: (p, v) => (p.placements as string[]).includes(v),
    }),
  );
  if (!data) return <DeniedState />;
  const addButton = data.canUpdate ? (
    <Button prefix={<PlusIcon />} onClick={() => setEditing({})}>
      New promotion
    </Button>
  ) : null;
  return (
    <>
      <Head action={addButton} />
      <ListToolbar
        placeholder="Search promotions"
        facets={[
          { key: "status", label: "Status", options: Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })) },
          { key: "placement", label: "Shown in", options: PROMO_PLACEMENTS.map((value) => ({ value, label: PLACEMENTS[value].label })) },
        ]}
      />
      <SettingsCard title="All promotions">
        <ResourceTable
          label="Promotions"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(p) => p.id}
          rowLabel={(p) => p.title}
          empty={
            data.rows.length ? (
              "No promotion matches that search."
            ) : (
              <EmptyState icon={MegaphoneIcon} title="No promotions yet" description="Put an offer in the promo bar, a popup or on the home page." action={addButton} />
            )
          }
          columns={[
            { header: "Title", kind: "name", cell: (p) => <span className="whitespace-normal">{p.title}</span> },
            { header: "Shown in", secondary: true, cell: (p) => <span className="whitespace-normal">{placesText(p)}</span> },
            { header: "Window", secondary: true, cell: datesText },
            { header: "Status", cell: (p) => <StatusPill status={p.status} /> },
            ...(data.canUpdate
              ? [
                  {
                    header: "Actions",
                    numeric: true,
                    cell: (p: Row) => (
                      <div className="flex items-center justify-end gap-2">
                        <ActiveToggle p={p} />
                        <ActionButton tip="Edit promotion" aria-label={`Edit ${p.title}`} onClick={() => setEditing({ promotion: p })}>
                          <PencilIcon />
                        </ActionButton>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </SettingsCard>
      <Pager page={paged.page} pages={paged.pages} />
      {editing ? <PromotionDialog promotion={editing.promotion} data={data} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function PromotionDialog({ promotion, data, onClose }: { promotion?: Row; data: Data; onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState(() => ({
    title: promotion?.title ?? "",
    blurb: promotion?.blurb ?? "",
    badge: promotion?.badge ?? "",
    imageUrl: promotion?.imageUrl ?? "",
    code: promotion?.code ?? "",
    ctaLabel: promotion?.ctaLabel ?? "Claim offer",
    ctaHref: promotion?.ctaHref ?? "",
    startsOn: promotion?.startsOn ?? "",
    endsOn: promotion?.endsOn ?? "",
    priority: String(promotion?.priority ?? 0),
  }));
  const [placements, setPlacements] = useState<PromoPlacement[]>(promotion?.placements ?? ["bar"]);
  const [active, setActive] = useState(promotion?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (p: PromoPlacement, on: boolean) => setPlacements((cur) => (on ? [...cur, p] : cur.filter((x) => x !== p)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (placements.length === 0) return setError("Pick at least one place to show it.");
    setError(null);
    setPending(true);
    try {
      const res = await savePromotionFn({
        data: {
          id: promotion?.id,
          placements,
          active,
          title: form.title,
          blurb: form.blurb,
          badge: form.badge,
          imageUrl: form.imageUrl,
          code: form.code,
          ctaLabel: form.ctaLabel,
          ctaHref: form.ctaHref,
          startsOn: form.startsOn || undefined,
          endsOn: form.endsOn || undefined,
          priority: Number.parseInt(form.priority, 10) || 0,
        },
      });
      if (!res.ok) return setError("That promotion no longer exists.");
      toast.success(promotion ? "Promotion saved" : "Promotion added");
      await router.invalidate();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={promotion ? `Edit ${promotion.title}` : "New promotion"} description={`Today is ${day(data.today)} in the kitchen.`}>
      <form onSubmit={submit} className="grid gap-4">
        <Field id="prm-title" label="Title">
          <Input id="prm-title" required maxLength={120} placeholder="Ramadan special" value={form.title} onChange={set("title")} />
        </Field>
        <Field id="prm-blurb" label="One-line blurb (optional)">
          <Input id="prm-blurb" maxLength={160} placeholder="Shown in the bar, the popup and the card" value={form.blurb} onChange={set("blurb")} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field id="prm-badge" label="Headline (optional)">
            <Input id="prm-badge" maxLength={24} placeholder="15% off" value={form.badge} onChange={set("badge")} />
          </Field>
          <Field id="prm-code" label="Code (optional)">
            <Input id="prm-code" maxLength={64} placeholder="WELCOME15" value={form.code} onChange={set("code")} />
          </Field>
        </div>
        <Field id="prm-image" label="Image (optional)">
          <ImageField id="prm-image" area="promotions" value={form.imageUrl} onChange={(imageUrl) => setForm((f) => ({ ...f, imageUrl }))} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field id="prm-cta" label="Button label">
            <Input id="prm-cta" required maxLength={40} value={form.ctaLabel} onChange={set("ctaLabel")} />
          </Field>
          <Field id="prm-href" label="Button link (optional)">
            <Input id="prm-href" maxLength={500} placeholder="Default: /plan" pattern="(/[^/].*|/|https://.+)" title="Start with / or https://" value={form.ctaHref} onChange={set("ctaHref")} />
          </Field>
        </div>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Where it shows</legend>
          {PROMO_PLACEMENTS.map((p) => (
            <Label key={p} className="flex items-start gap-2 text-sm font-normal">
              <Checkbox checked={placements.includes(p)} onCheckedChange={(v) => toggle(p, v === true)} className="mt-0.5" />
              <span className="grid gap-0.5">
                <span className="font-medium">{PLACEMENTS[p].label}</span>
                <span className="text-xs text-muted-foreground">{PLACEMENTS[p].hint}</span>
              </span>
            </Label>
          ))}
        </fieldset>
        <div className="grid grid-cols-3 gap-4">
          <Field id="prm-from" label="Starts (optional)">
            <Input id="prm-from" type="date" value={form.startsOn} onChange={set("startsOn")} />
          </Field>
          <Field id="prm-until" label="Ends (optional)">
            <Input id="prm-until" type="date" min={form.startsOn || undefined} value={form.endsOn} onChange={set("endsOn")} />
          </Field>
          <Field id="prm-priority" label="Priority">
            <Input id="prm-priority" type="number" inputMode="numeric" min={-1000} max={1000} value={form.priority} onChange={set("priority")} />
          </Field>
        </div>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} /> Switched on
        </Label>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {promotion ? "Save" : "Add promotion"}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
