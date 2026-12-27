"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { HealthForm } from "@/components/health-form/health-form";
import { dietStyles } from "@/lib/catalog/meal-styles";
import { dietPlans } from "@/lib/catalog/types";
import type { HealthFormInputs } from "@/lib/health-form/inputs-core";
import { initialSelections, type WizardSelections } from "@/lib/wizard/selections";
import { wizardSession } from "@/lib/wizard/session";
import { selectablePlans } from "./plan-filter";
import { Wizard } from "./wizard";

type Props = Omit<ComponentProps<typeof Wizard>, "sections" | "onSection"> & {
  /** What each weekly section (Bowls) needs; empty until one is on sale. */
  sections?: HealthFormInputs[];
};

/** `picks` is set once the customer changes section here: the link's quote and prefill no longer apply. */
type View = { style: string | null; picks?: WizardSelections; opens?: string };

/** Veg | Non-Veg, then Tiffins | Bowls | Paranthas. Size-card sections are the wizard; weekly ones the by-the-week form. */
export function PlanBuilder({ sections = [], ...wizard }: Props) {
  const { catalog, initial = initialSelections, quote = null, origin = "subscribe" } = wizard;
  const sectionOf = (planKey: string | null | undefined) => sections.find((x) => x.client.plans.some((p) => p.key === planKey))?.category ?? null;
  const [view, setView] = useState<View>(() => {
    const linked = quote ? null : sections.find((x) => x.category === wizard.initialStyle)?.category;
    return { style: linked ?? (wizard.initialStyle && !quote ? null : sectionOf(initial.planKey)) };
  });

  // "Edit plan" from checkout reopens the section the saved plan belongs to.
  useEffect(() => {
    if (!sections.length || quote || wizard.initialStyle || wizardSession.origin() !== origin) return;
    const saved = wizardSession.selections();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved?.planKey && catalog.plans.some((p) => p.key === saved.planKey)) setView({ style: sectionOf(saved.planKey) });
    // Mount-only restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = (diet: string, style: string) => {
    const section = sections.find((x) => x.category === style);
    const plan = section ? section.client.plans.find((p) => p.dietPlanKey === diet) : catalog.plans.find((p) => p.key === diet);
    wizardSession.clearDraft();
    setView({ style: section && plan ? style : null, opens: style, picks: { ...initialSelections, planKey: plan?.key ?? diet, mealSlots: plan?.offeredSlots ?? [] } });
  };

  const codes = quote?.codes.length ? quote.codes : wizard.promoCodes;
  const section = sections.find((x) => x.category === view.style);
  if (!section) {
    const switched = view.picks && { initial: view.picks, initialStyle: view.opens, quote: null, promoCodes: codes };
    return <Wizard key={view.opens ?? "first"} {...wizard} {...switched} sections={sections.map((x) => x.category)} onSection={open} />;
  }

  const window = wizard.renewalWindows?.[section.category];
  const mine = section.client.plans.some((p) => p.key === initial.planKey);
  const trials = wizard.trial != null;
  return (
    <HealthForm
      key={section.category}
      catalog={section.client}
      rules={section.rules}
      weeks={section.weeks}
      trial={section.trial}
      today={section.today}
      holidayDates={section.holidayDates}
      initial={view.picks ?? (mine ? initial : initialSelections)}
      quote={!view.picks && mine ? quote : null}
      promoCodes={codes}
      origin={origin}
      closeHref={wizard.closeHref}
      startBound={window?.earliestStart ?? null}
      lastTiffin={window?.lastTiffin ?? null}
      checkout={wizard.checkout}
      signIn={wizard.signIn}
      modes={wizard.modes ?? []}
      intro={wizard.intro}
      section={{
        style: section.category,
        // The same diets the wizard lists: not Health, nor the sections' own plans.
        diets: selectablePlans({ ...catalog, plans: dietPlans(catalog.plans).filter((p) => p.planType === (wizard.initialPlanType ?? "tiffin")) }),
        stylesFor: (diet) => dietStyles(catalog, diet, trials, sections.map((x) => x.category)),
        onLeave: open,
      }}
    />
  );
}
