import { Button } from "@foundry/ui/admin/button";
import { DestructiveActionModal } from "@foundry/ui/admin/destructive-action-modal";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { Input } from "@foundry/ui/admin/input";
import { PageLoading } from "@foundry/navigation/page-loading";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { errorText } from "../../../../lib/error-copy";
import { importPreviewFn, importWorkbookFn } from "../../../../lib/import/import.fns";
import type { ImportPreview } from "../../../../lib/import/service";

export const Route = createFileRoute("/app/staff/settings/import")({
  loader: () => importPreviewFn(),
  pendingComponent: () => <PageLoading layout="list" />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: ImportPage,
});

const REFUSALS: Record<string, string> = {
  has_paid_orders: "Money has been received for an order, so the workbook cannot be reimported.",
  open_payment_link: "A card payment link was made recently, and Stripe may still report a payment for it. Try again 4 days after the last card link was made. Cancelling the link does not shorten the wait.",
  not_owner: "Only an owner can import.",
  not_confirmed: "Type REIMPORT to confirm.",
};

const COUNTS = [
  ["dishes", "Dishes"],
  ["mealSizes", "Meal sizes"],
  ["menuWeeks", "Menu weeks"],
  ["orders", "Orders"],
  ["paidOrders", "Orders with money received"],
] as const;

function ImportPage() {
  const preview = Route.useLoaderData();
  if (!preview) return <DeniedState />;
  return <ImportCard preview={preview} />;
}

function ImportCard({ preview }: { preview: ImportPreview }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const blocked = preview.paidOrders ? REFUSALS.has_paid_orders : preview.openLinks ? REFUSALS.open_payment_link : null;

  async function reimport() {
    if (!file) return;
    setError(null);
    setPending(true);
    try {
      const data = new FormData();
      data.set("file", file);
      data.set("replace", "true");
      data.set("confirm", "REIMPORT");
      const res = await importWorkbookFn({ data });
      if (!res.ok) return setError("reason" in res ? res.reason : (REFUSALS[res.code] ?? errorText(new Error(res.code))));
      const c = res.counts;
      setDone(`Imported ${c.dishes} dishes, ${c.ingredients} ingredients, ${c.recipeLines} recipe lines and ${c.mealSizes} meal sizes.`);
      setConfirming(false);
      setFile(null);
      toast.success("Workbook imported");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsCard
      title="Reimport workbook"
      description="Replaces the kitchen with the Indian Meal Plan Master System workbook."
      footer={<FormError error={blocked} />}
      action={
        <Button type="button" variant="error" disabled={!file || Boolean(blocked)} onClick={() => setConfirming(true)}>
          Reimport
        </Button>
      }
    >
      <div className="grid max-w-2xl gap-5 text-sm">
        {done ? <p role="status" className="font-medium">{done}</p> : null}
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {COUNTS.map(([key, label]) => (
            <div key={key}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-mono text-lg">{preview[key]}</dd>
            </div>
          ))}
        </dl>
        <div className="grid gap-2">
          <p className="font-medium">Deleted for good</p>
          <ul className="grid list-disc gap-1 pl-5 text-muted-foreground">
            <li>All orders, with their delivery days, payment records and history. Unsent emails about them are dropped.</li>
            <li>All weekly menus and customers' dish picks.</li>
            <li>Meal time settings and meal size discounts.</li>
            <li>Dishes, recipes, meal sizes and ingredients, including changes made in the app.</li>
          </ul>
          <p className="text-muted-foreground">
            Daily costs, the cycle start and the cycle length go back to the workbook's values. Plan names, descriptions, calories, prices and the names
            of the standard plan lengths also come from the workbook. Customers, inquiries, tickets and wallet credit stay.
          </p>
        </div>
        <Field id="workbook" label="Workbook (.xlsx, up to 5 MB)">
          {/* Remounted after a success so the chosen file name clears. */}
          <Input key={done} id="workbook" type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
      </div>
      <DestructiveActionModal
        open={confirming}
        onCancel={() => {
          setConfirming(false);
          setError(null);
        }}
        onConfirm={reimport}
        title="Delete and reimport?"
        description={`Deletes orders (${preview.orders}) and menu weeks (${preview.menuWeeks}), and replaces the catalogue.`}
        confirmLabel="Delete and reimport"
        verificationPhrase="REIMPORT"
        irreversibleDescription="This cannot be undone."
        loading={pending}
        error={error}
      />
    </SettingsCard>
  );
}
