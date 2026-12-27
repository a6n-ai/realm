import type { HealthForm } from "@/components/health-form/health-form";
import type { CheckoutProps } from "@/lib/checkout/load-props.types";
import type { RenewalWindow, SubSummary } from "@/lib/deliveries/customer-deliveries.service.d1";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import type { PlanType } from "@/db/schema/enums";
import type { HealthFormInputs } from "@/lib/health-form/inputs-core";
import { modeOptions, subscribeMeta, wizardPlanType } from "@/lib/health-form/page-meta";
import { LIVE, inOrderStatuses } from "@/lib/orders/status";
import type { QuickRenewData } from "@/lib/renewals/quick-renew-types";
import { renewPageMode } from "@/lib/renewals/renew-selections";
import { withFirstStart } from "@/lib/wizard/builder-inputs.pure";
import { quoteCodes, quoteCoins, selectionsFromQuote, type QuoteParams, type WizardSelections } from "@/lib/wizard/selections";
import type { Wizard } from "@/components/wizard/wizard";
import type { CurrentPlanSummary } from "@/components/wizard/current-plan-hint";
import type { ComponentProps } from "react";

export type RenewDeps<U> = {
  renewForm: (userId: U) => Promise<{ mode: PlanType; kind: "health" | "wizard" }>;
  findUnpaidRenewalForOwner: (userId: U) => Promise<{ payPublicId: string | null } | null>;
  loadHealthFormInputs: (orgId: string | null, mode: PlanType) => Promise<HealthFormInputs | null>;
  loadSectionInputs: (orgId: string | null) => Promise<HealthFormInputs[]>;
  loadQuickRenewForCustomer: (userId: U, orgId: string | null, mode: PlanType) => Promise<QuickRenewData | null>;
  loadCheckoutProps: (orgId: string | null) => Promise<CheckoutProps | null>;
  openModes: (orgId: string | null) => Promise<PlanType[]>;
  loadPriorSelections: (userId: U, client: ClientCatalogSnapshot, mode: PlanType) => Promise<WizardSelections>;
  myRenewalWindows: (userId: U, categories: string[]) => Promise<Record<string, RenewalWindow>>;
  mySubscriptionsSummary: (userId: U) => Promise<SubSummary[]>;
  loadBuilderInputs: (orgId: string | null) => Promise<{ client: ClientCatalogSnapshot; today: Date; holidayDates: string[]; holidayNames: Record<string, string>; popular: any; trial: any }>;
};

export type RenewParams = QuoteParams & { full?: string; style?: string };

/** The signed-in customer's renewal page. `userId` must be the session's: checkout props are read for the session. */
async function renewPageData<U>(d: RenewDeps<U>, userId: U, orgId: string | null, params: RenewParams) {
  const quoteParams = Boolean(params.p);
  const full = params.full === "1";
  const { mode, kind } = await d.renewForm(userId);
  const unpaid = quoteParams || full ? null : await d.findUnpaidRenewalForOwner(userId);
  if (unpaid) return { kind: "unpaid" as const, payPublicId: unpaid.payPublicId };
  const health = kind === "health" ? await d.loadHealthFormInputs(orgId, mode) : null;
  if (health) return { kind: "health" as const, mode, text: subscribeMeta(mode), form: await healthProps(d, userId, orgId, params, full, mode, health) };
  // A link to one section (?style=bowls) opens that section, not the one-tap renewal of another plan.
  const quick = quoteParams || full || params.style ? null : await d.loadQuickRenewForCustomer(userId, orgId, mode);
  if (quick && renewPageMode({ quoteParams, full, data: quick }) === "quick") {
    const [checkout, open] = await Promise.all([d.loadCheckoutProps(orgId), d.openModes(orgId)]);
    if (!checkout) return { kind: "unavailable" as const };
    return { kind: "quick" as const, mode, quick, checkout, modes: modeOptions(open) };
  }
  const [wizard, sections] = await Promise.all([wizardProps(d, userId, orgId, params, full, mode), d.loadSectionInputs(orgId)]);
  return { kind: "wizard" as const, mode, wizard, sections };
}

async function healthProps<U>(d: RenewDeps<U>, userId: U, orgId: string | null, params: RenewParams, full: boolean, mode: PlanType, health: HealthFormInputs) {
  const [prior, renewalWindows, checkout, open] = await Promise.all([
    d.loadPriorSelections(userId, health.client, mode),
    d.myRenewalWindows(userId, [health.category]),
    d.loadCheckoutProps(orgId),
    d.openModes(orgId),
  ]);
  const quoted = selectionsFromQuote(health.client, params);
  const window = renewalWindows[health.category];
  const initial = withFirstStart(health.client, quoted ?? prior, health.today, window?.earliestStart ?? null, health.holidayDates);
  return {
    catalog: health.client,
    rules: health.rules,
    weeks: health.weeks,
    trial: health.trial,
    initial,
    today: health.today,
    holidayDates: health.holidayDates,
    origin: full ? "subscribe" : "renew",
    closeHref: "/me",
    startBound: window?.earliestStart ?? null,
    lastTiffin: window?.lastTiffin ?? null,
    quote: quoted ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params) } : null,
    promoCodes: quoted ? [] : quoteCodes(params),
    checkout: checkout ?? undefined,
    modes: modeOptions(open),
  } satisfies ComponentProps<typeof HealthForm>;
}

// Checked with `satisfies`, not a return type: Wizard also takes JSX props, which never come from here.
async function wizardProps<U>(d: RenewDeps<U>, userId: U, orgId: string | null, params: RenewParams, full: boolean, mode: PlanType) {
  const [{ client, today, holidayDates, holidayNames, popular, trial }, subs] = await Promise.all([
    d.loadBuilderInputs(orgId),
    d.mySubscriptionsSummary(userId),
  ]);
  const prior = await d.loadPriorSelections(userId, client, mode);
  // A renewal keeps its length and lands on its start date already picked: the first day
  // the plan starts on after the running plan's last tiffin (or tomorrow when none runs).
  // A staff estimate link wins over the last order: it is what the customer just agreed to.
  const quoted = selectionsFromQuote(client, params);
  const base = quoted ?? prior;
  const foodCategory = client.plans.find((p) => p.key === base.planKey)?.foodCategory;
  const [renewalWindows, checkout, open] = await Promise.all([
    d.myRenewalWindows(userId, client.plans.map((p) => p.foodCategory)),
    d.loadCheckoutProps(orgId),
    d.openModes(orgId),
  ]);
  const initial = withFirstStart(client, base, today, foodCategory ? renewalWindows[foodCategory]?.earliestStart ?? null : null, holidayDates);
  const live = subs.filter((s) => inOrderStatuses(LIVE, s.status));
  const currentRow =
    live.find((s) => s.status === "active") ??
    live.find((s) => s.status === "paused") ??
    live[0];
  const current: CurrentPlanSummary | null = currentRow
    ? {
        planName: currentRow.planName,
        mealSizeName: currentRow.mealSizeName,
        daysPerWeek: currentRow.daysPerWeek,
        status: currentRow.status,
        startDate: currentRow.startDate,
      }
    : null;

  return {
    catalog: client,
    initialPlanType: wizardPlanType(mode),
    initialStyle: params.style ?? null,
    closeHref: "/me",
    exitHref: "/me",
    origin: full ? "subscribe" : "renew",
    initial,
    checkout: checkout ?? undefined,
    quote: quoted ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params) } : null,
    // Promo links carry only ?c=CODE (lib/landing/promos.ts subscribeHref); it has to survive sign-in.
    promoCodes: quoted ? [] : quoteCodes(params),
    currentPlan: current,
    renewalWindows,
    holidayDates,
    holidayNames,
    popular,
    existingStartDates: live.map((s) => s.startDate).filter(Boolean),
    trial,
    modes: modeOptions(open),
  } satisfies ComponentProps<typeof Wizard>;
}

/** The signed-in customer's renewal page, over whichever store `deps` read. */
export const renewWith = <U>(d: RenewDeps<U>) => (userId: U, orgId: string | null, params: RenewParams) => renewPageData(d, userId, orgId, params);
