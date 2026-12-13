import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { Input } from "@foundry/ui/admin/input";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { errorText } from "../../../../lib/error-copy";
import { deliverySettingsFn, saveGeneralFn } from "../../../../lib/settings/settings.fns";

export const Route = createFileRoute("/app/staff/settings/general")({
  loader: () => deliverySettingsFn(),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: GeneralSettingsPage,
});

const ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["Asia/Dubai"];

function GeneralSettingsPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  return <TimeAndRegionCard general={data.general} canUpdate={data.canUpdate} />;
}

function TimeAndRegionCard({ general, canUpdate }: { general: { timeZone: string; deliveryDays: readonly number[]; cutoffHour: number }; canUpdate: boolean }) {
  const router = useRouter();
  const [timeZone, setTimeZone] = useState(general.timeZone);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await saveGeneralFn({
        data: {
          timeZone,
          deliveryDays: [...general.deliveryDays],
          cutoffHour: general.cutoffHour,
        },
      });
      toast.success("General settings saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save}>
      <SettingsCard
        title="Time and region"
        description="Timezone and currency for orders and schedules."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field id="timezone" label="Timezone">
            <Input id="timezone" list="timezones" required disabled={!canUpdate} value={timeZone} onChange={(e) => setTimeZone(e.target.value)} />
            <datalist id="timezones">
              {ZONES.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </Field>
          <Field id="currency" label="Currency">
            <Input id="currency" readOnly value="AED" aria-describedby="currency-hint" />
            <p id="currency-hint" className="text-xs text-muted-foreground">All amounts are in UAE dirhams.</p>
          </Field>
        </div>
      </SettingsCard>
    </form>
  );
}
