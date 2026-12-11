import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CARD } from "../../components/home/parts";
import { DeliveryForm } from "../../components/subscribe/delivery-form";
import { PageHeader } from "../../components/subscribe/page-header";
import { Review } from "../../components/subscribe/review";
import { SignIn } from "../../components/subscribe/sign-in";
import { StepProgress } from "../../components/subscribe/step-progress";
import { PlanSummary, useQuote } from "../../components/subscribe/summary";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
import { formatDay, fromIso, lastDelivery, PORTIONS } from "../../lib/plan-builder";
import { deliveryDaysLabel } from "../../lib/rules";
import { getSiteUrls } from "../../lib/site.fns";
import { type ChoiceSearch, mealsText, missingStep, parseChoices, rulesFor, sizeFor } from "../../lib/subscribe/choices";
import { meFn } from "../../lib/subscribe/me.fns";
import { offerFn } from "../../lib/subscribe/public.fns";
import { STEP_NAMES } from "../../lib/subscribe/steps";

const TITLES = { 4: "Sign in", 5: "Where should we deliver?", 6: "Check your plan" };

/** The public stepper at `step`, with the choices already made. */
function planUrl(publicUrl: string, c: ChoiceSearch, step: number) {
  const url = new URL("/plan", publicUrl);
  for (const [k, v] of Object.entries({ ...c, step })) if (v !== undefined) url.searchParams.set(k, String(v));
  return url.href;
}

function Subscribe() {
  const { offer, me, siteKey, publicUrl } = Route.useLoaderData();
  const c = Route.useSearch();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const size = sizeFor(offer.sizes, c)!;
  const quote = useQuote(size.id, c.days, c.freq);

  const needsDetails = me.state === "ok" && (!me.profile.phone || !me.profile.address);
  const step = me.state !== "ok" ? 4 : needsDetails || editing ? 5 : 6;

  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus();
  }, [step]);

  const rules = rulesFor(offer, c.freq);
  const start = fromIso(c.start!);

  return (
    <>
      <PageHeader publicUrl={publicUrl} />
      <main data-page="app-subscribe" className="mx-auto grid w-full max-w-[90rem] gap-10 px-5 pt-2 pb-16 sm:px-8 lg:grid-cols-[minmax(0,1fr)_25rem] xl:px-20">
        <div className="flex min-w-0 flex-col gap-7">
          <StepProgress step={step} names={STEP_NAMES} />
          <div key={step} className={`${CARD} flex flex-col gap-6 p-5 transition-opacity duration-200 sm:p-10 motion-reduce:transition-none starting:opacity-0`}>
            <h1 ref={heading} tabIndex={-1} className="type-h2 font-bold outline-none">
              {TITLES[step]}
            </h1>
            {me.state === "conflict" ? (
              <p role="alert" className="type-body">
                We could not set up this account. Please contact us.
              </p>
            ) : step === 4 ? (
              <SignIn siteKey={siteKey} onDone={() => router.invalidate()} />
            ) : me.state === "ok" && step === 5 ? (
              <DeliveryForm
                profile={me.profile}
                onSaved={async () => {
                  await router.invalidate();
                  setEditing(false);
                }}
              />
            ) : me.state === "ok" ? (
              <Review profile={me.profile} days={c.days!} start={c.start!} freq={c.freq} planUrl={planUrl(publicUrl, c, 3)} onEdit={() => setEditing(true)} />
            ) : null}
            <a href={planUrl(publicUrl, c, 3)} className="inline-flex min-h-11 items-center self-start type-label font-medium underline underline-offset-4">
              Back to your plan
            </a>
          </div>
        </div>
        <PlanSummary
          planName={size.planName}
          line={`${mealsText(c.meals!)}, ${PORTIONS.find((p) => p.id === c.portion)!.label} portion`}
          rows={[
            ["Duration", `${c.days} days, ${deliveryDaysLabel(rules)}`],
            ["First delivery", formatDay(start)],
            ["Last delivery", formatDay(lastDelivery(start, c.days!, rules))],
          ]}
          quote={quote}
        />
      </main>
    </>
  );
}

export const Route = createFileRoute("/app/subscribe")({
  validateSearch: (search: Record<string, unknown>): ChoiceSearch => parseChoices(search),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [offer, urls] = await Promise.all([offerFn(), getSiteUrls()]);
    const missing = missingStep(deps, offer);
    // A stale or unfinished choice is made again on the public page, where the choosing happens.
    if (missing) throw redirect({ href: planUrl(urls.publicUrl, deps, missing) });
    const [me, config] = await Promise.all([meFn(), getSignUpConfigFn()]);
    return { offer, me, publicUrl: urls.publicUrl, siteKey: config.siteKey };
  },
  head: () => ({ meta: [{ title: "Subscribe - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: Subscribe,
});
