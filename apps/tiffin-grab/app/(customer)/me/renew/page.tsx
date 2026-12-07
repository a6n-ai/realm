import type { Metadata } from "next";
import { requireCustomerIdOrRedirect } from "@/lib/account/customer";
import { currentUserId } from "@/lib/services/session-service";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { myRenewalWindows, mySubscriptionsSummary } from "@/lib/deliveries/customer-deliveries.service";
import { loadBuilderInputs, withFirstStart } from "@/lib/wizard/builder-inputs";
import { PageShell } from "@/components/ds";
import { modeOptions, renewForm, renewMeta, wizardPlanType } from "@/lib/health-form/page-meta";
import { loadHealthFormInputs } from "@/lib/health-form/inputs";
import { openModes } from "@/lib/mode/open-modes";
import { HealthForm } from "@/components/health-form/health-form";
import { ModeSync } from "./mode-sync";
import { RenewCheckout } from "./quick-renew-client";
import { CheckoutUnavailable } from "@/components/checkout/checkout-unavailable";
import { loadCheckoutProps } from "@/lib/checkout/load-props";
import { UnpaidRenewalNotice } from "@/components/renew/unpaid-renewal-notice";
import { findUnpaidRenewalForOwner, loadPriorSelections, loadQuickRenewForCustomer } from "@/lib/renewals/quick-renew.service";
import { renewPageMode } from "@/lib/renewals/renew-selections";
import { Wizard } from "@/components/wizard/wizard";
import { quoteCodes, quoteCoins, selectionsFromQuote, type QuoteParams } from "@/lib/wizard/selections";
import type { CurrentPlanSummary } from "@/components/wizard/current-plan-hint";
import { LIVE, inOrderStatuses } from "@/lib/orders/status";

// No redirect here: the page itself sends a signed-out visitor to sign in.
export async function generateMetadata(): Promise<Metadata> {
  const userId = await currentUserId();
  return userId == null ? {} : renewMeta((await renewForm(userId)).kind);
}

export default async function RenewPlanPage({ searchParams }: { searchParams: Promise<QuoteParams & { full?: string }> }) {
  const userId = await requireCustomerIdOrRedirect();
  const params = await searchParams;
  const quoteParams = Boolean(params.p);
  const full = params.full === "1";
  const orgId = await resolveRequestOrg();
  const { mode, kind } = await renewForm(userId);
  const unpaid = quoteParams || full ? null : await findUnpaidRenewalForOwner(userId);
  if (unpaid) return <PageShell><UnpaidRenewalNotice payPublicId={unpaid.payPublicId} /></PageShell>;
  const health = kind === "health" ? await loadHealthFormInputs(orgId, mode) : null;
  if (health) {
    const [prior, renewalWindows, checkout, open] = await Promise.all([
      loadPriorSelections(userId, health.client, mode),
      myRenewalWindows(userId, [health.category]),
      loadCheckoutProps(orgId),
      openModes(orgId),
    ]);
    const quoted = selectionsFromQuote(health.client, params);
    const window = renewalWindows[health.category];
    const initial = withFirstStart(health.client, quoted ?? prior, health.today, window?.earliestStart ?? null, health.holidayDates);
    return (
      <PageShell>
        <ModeSync mode={mode} />
        <div className="mx-auto w-full max-w-5xl">
          <HealthForm
            catalog={health.client}
            rules={health.rules}
            weeks={health.weeks}
            trial={health.trial}
            initial={initial}
            today={health.today}
            holidayDates={health.holidayDates}
            origin={full ? "subscribe" : "renew"}
            closeHref="/me"
            startBound={window?.earliestStart ?? null}
            lastTiffin={window?.lastTiffin ?? null}
            quote={quoted ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params) } : null}
            promoCodes={quoted ? [] : quoteCodes(params)}
            checkout={checkout ?? undefined}
            freeDelivery={health.freeDelivery}
            modes={modeOptions(open)}
          />
        </div>
      </PageShell>
    );
  }
  const data = quoteParams || full ? null : await loadQuickRenewForCustomer(userId, orgId, mode);
  if (data && renewPageMode({ quoteParams, full, data }) === "quick") {
    const [checkout, open] = await Promise.all([loadCheckoutProps(orgId), openModes(orgId)]);
    if (!checkout) return <CheckoutUnavailable />;
    return (
      <PageShell>
        <ModeSync mode={mode} />
        <div className="mx-auto w-full max-w-5xl">
          <RenewCheckout data={data} checkout={checkout} modes={modeOptions(open)} />
        </div>
      </PageShell>
    );
  }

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
  const [renewalWindows, checkout, open] = await Promise.all([
    myRenewalWindows(userId, client.plans.map((p) => p.foodCategory)),
    loadCheckoutProps(orgId),
    openModes(orgId),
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

  return (
    <PageShell>
      <ModeSync mode={mode} />
      <div className="mx-auto w-full max-w-3xl">
        {/* No page header: the wizard's own top bar and step questions say where you are, same as the quick renew screen. */}
        <Wizard
          catalog={client}
          initialPlanType={wizardPlanType(mode)}
          closeHref="/me"
          exitHref="/me"
          origin={full ? "subscribe" : "renew"}
          initial={initial}
          checkout={checkout ?? undefined}
          quote={quoted ? { picks: initial, codes: quoteCodes(params), coins: quoteCoins(params) } : null}
          // Promo links carry only ?c=CODE (lib/landing/promos.ts subscribeHref); without this the code was lost at sign-in.
          promoCodes={quoted ? [] : quoteCodes(params)}
          currentPlan={current}
          renewalWindows={renewalWindows}
          holidayDates={holidayDates}
          popular={popular}
          existingStartDates={live.map((s) => s.startDate).filter(Boolean)}
          trial={trial}
          modes={modeOptions(open)}
        />
      </div>
    </PageShell>
  );
}
