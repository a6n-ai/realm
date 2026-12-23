"use client";

import { useState } from "react";
import { Button, Sheet } from "@/components/kit";
import { AddonsPanel } from "@/components/wizard/addons-panel";
import { Checkout } from "@/components/checkout/checkout";
import { RenewPlanStep } from "@/components/renew/renew-plan-step";
import { ModeSwitch } from "@/components/customer/shell/mode-switch";
import { wizardSession } from "@/lib/wizard/session";
import type { PlanType } from "@/db/schema/enums";
import { useQuickRenew } from "@/components/renew/use-quick-renew";
import type { QuickRenewData } from "@/lib/renewals/quick-renew-types";
import type { CheckoutProps } from "@/lib/checkout/load-props.types";

/**
 * Plan, Delivery and Payment slide in place and this component never unmounts, so picks survive Back; a refresh
 * loses unsaved plan edits. Checkout's useBounceAfterPaid must be the only one: a second fights it over the SEEN stamp.
 */
export function RenewCheckout({ data, checkout, modes = [] }: { data: QuickRenewData; checkout: CheckoutProps; modes?: { mode: PlanType; label: string }[] }) {
  // A server refresh hands down a new `data.initial` object; the first one is what `q.sel` started as.
  const [initial] = useState(data.initial);
  const q = useQuickRenew({ ...data, submitLabel: "", onSubmit: async () => null });
  const [addonsOpen, setAddonsOpen] = useState(false);

  return (
    <>
      <Checkout
        {...checkout}
        closeHref="/me"
        plan={{
          body: <RenewPlanStep q={q} data={data} changePlanHref="/me/renew?full=1" onOpenAddons={() => setAddonsOpen(true)} />,
          selections: q.sel,
          price: q.price.result,
          canContinue: q.canSubmit,
          pending: q.price.loading,
          trailing: modes.length > 1 ? <ModeSwitch mode="tiffin" options={modes} ask={q.sel !== initial} onPick={() => wizardSession.clearDraft()} hrefFor={(next) => `/me/renew?mode=${next}`} /> : undefined,
        }}
      />
      <Sheet
        bottom
        open={addonsOpen}
        onClose={() => setAddonsOpen(false)}
        title="Add to every tiffin?"
        footer={<Button variant="primary" size="lg" className="w-full" onClick={() => setAddonsOpen(false)}>{q.addonCount > 0 ? "Done" : "Skip extras"}</Button>}
      >
        <p className="text-muted-foreground -mt-1 mb-3 text-footnote">Optional extras for your {q.meal?.name ?? "meal"}, billed per tiffin.</p>
        <AddonsPanel bare addons={q.addons} categoryLabels={q.catalog.categoryLabels} categoryIcons={q.catalog.categoryIcons} selections={q.sel} set={q.set} className="pb-2" />
      </Sheet>
    </>
  );
}
