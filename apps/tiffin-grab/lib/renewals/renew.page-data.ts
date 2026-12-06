import { loadCheckoutProps } from "@/lib/checkout/load-props";
import { myRenewalWindows, mySubscriptionsSummary } from "@/lib/deliveries/customer-deliveries.service";
import type { PlanType } from "@/db/schema/enums";
import { currentMode } from "@/lib/mode/current-mode";
import { LIVE, inOrderStatuses } from "@/lib/orders/status";
import { findUnpaidRenewalForOwner, loadPriorSelections, loadQuickRenewForCustomer } from "@/lib/renewals/quick-renew.service";
import { renewPageMode } from "@/lib/renewals/renew-selections";
import { loadBuilderInputs, withFirstStart } from "@/lib/wizard/builder-inputs";
import { quoteCodes, quoteCoins, selectionsFromQuote, type QuoteParams } from "@/lib/wizard/selections";
import type { Wizard } from "@/components/wizard/wizard";
import type { CurrentPlanSummary } from "@/components/wizard/current-plan-hint";
import type { ComponentProps } from "react";

export type RenewParams = QuoteParams & { full?: string };

/** The signed-in customer's renewal page. `userId` must be the session's: checkout props are read for the session. */
export async function renewPageData(userId: bigint, orgId: string | null, params: RenewParams) {
  const quoteParams = Boolean(params.p);
  const full = params.full === "1";
  const mode = await currentMode(userId);
  const unpaid = quoteParams || full ? null : await findUnpaidRenewalForOwner(userId);
  if (unpaid) return { kind: "unpaid" as const, payPublicId: unpaid.payPublicId };
  const quick = quoteParams || full ? null : await loadQuickRenewForCustomer(userId, orgId, mode);
  if (quick && renewPageMode({ quoteParams, full, data: quick }) === "quick") {
    const checkout = await loadCheckoutProps(orgId);
    if (!checkout) return { kind: "unavailable" as const };
    return { kind: "quick" as const, quick, checkout };
  }
  return { kind: "wizard" as const, wizard: await wizardProps(userId, orgId, params, full, mode) };
}

// Checked with `satisfies`, not a return type: Wizard also takes JSX props, which never come from here.
async function wizardProps(userId: bigint, orgId: string | null, params: RenewParams, full: boolean, mode: PlanType) {
  const [{ client, today, holidayDates, popular, trial }, subs] = await Promise.all([
    loadBuilderInputs(orgId),
    mySubscriptionsSummary(userId),
  ]);
  const prior = await loadPriorSelections(userId, client, mode);
  // A renewal keeps its length and lands on its start date already picked: the first day
  // the plan starts on after the running plan's last tiffin (or tomorrow when none runs).
  // A staff estimate link wins over the last order: it is what the customer just agreed to.
  const quoted = selectionsFromQuote(client, params);
  const base = quoted ?? prior;
  const foodCategory = client.plans.find((p) => p.key === base.planKey)?.foodCategory;
  const [renewalWindows, checkout] = await Promise.all([
    myRenewalWindows(userId, client.plans.map((p) => p.foodCategory)),
    loadCheckoutProps(orgId),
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

  // A renewal and a new order share the stepper; only the origin and the picks differ.
  return {
    catalog: client,
    closeHref: "/me",
    exitHref: "/me",
    origin: full ? "subscribe" : "renew",
    initial,
    checkout: checkout ?? undefined,
    quote: quoted ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params) } : null,
    // Promo links carry only ?c=CODE (lib/landing/promos.ts subscribeHref); without this the code was lost at sign-in.
    promoCodes: quoted ? [] : quoteCodes(params),
    currentPlan: current,
    renewalWindows,
    holidayDates,
    popular,
    existingStartDates: live.map((s) => s.startDate).filter(Boolean),
    trial,
  } satisfies ComponentProps<typeof Wizard>;
}
