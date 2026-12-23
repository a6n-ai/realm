import Link from "@/lib/web/link";
import { CheckCircle2Icon, ClockIcon, HourglassIcon } from "lucide-react";
import { Card } from "@foundry/ui/card";
import { ClaimPayment } from "@/components/customer/wallet/claim-payment";
import { StaticMapClient } from "@/components/maps/static-map-client";
import type { activatePageDataD1 as activatePageData } from "@/lib/account/activate.page-data.d1";

const STATES = {
  waitlisted: { Icon: HourglassIcon, title: "You're on the waitlist", body: "Delivery isn't open in your area yet. We'll email you the moment it is." },
  review: { Icon: ClockIcon, title: "Waiting for confirmation", body: "We're checking your payment. Your plan starts as soon as it's approved." },
  pay: { Icon: ClockIcon, title: "Almost there", body: "Your plan is reserved. Send your payment to get it started." },
  active: { Icon: CheckCircle2Icon, title: "You're subscribed", body: "Your plan is active. Welcome to TiffinGrab." },
};

export function ActivateView({ deploymentId, state, payment, location }: NonNullable<Awaited<ReturnType<typeof activatePageData>>>) {
  const copy = STATES[state];
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center gap-4 px-4 py-10">
      <Card className="gap-0 rounded-3xl p-6 shadow-sm sm:p-8">
        <span className="bg-primary/15 text-primary grid size-12 place-items-center rounded-full">
          <copy.Icon className="size-6" />
        </span>
        <h1 className="mt-5 text-title-1 leading-tight font-semibold tracking-tight">{copy.title}</h1>
        <p className="text-muted-foreground mt-2 text-subhead leading-relaxed">{copy.body}</p>
        <p className="text-muted-foreground mt-4 text-xs">
          Order <span className="text-foreground font-medium tabular-nums">{deploymentId}</span>
        </p>

        {payment && (
          <div className="bg-muted/40 mt-6 rounded-2xl p-4 text-sm">
            {payment.kind === "card-paused" ? (
              <p className="text-muted-foreground">Card payments are paused right now. Please contact us.</p>
            ) : payment.kind === "card" ? (
              <Link
                className="bg-primary text-primary-foreground inline-flex h-11 items-center rounded-full px-6 text-sm font-semibold"
                href={`/me/pay/${payment.paymentPublicId}`}
              >
                Pay by card
              </Link>
            ) : payment.kind === "claim" ? (
              <ClaimPayment ctx={payment.ctx} currency={payment.currency} />
            ) : (
              <p className="text-muted-foreground">
                Sign in to see payment details and confirm what you sent.{" "}
                <Link className="text-primary font-medium underline-offset-4 hover:underline" href="/me/wallet?tab=bills">
                  Open Finances
                </Link>
              </p>
            )}
          </div>
        )}

        {location && (
          <div className="mt-6 overflow-hidden rounded-2xl border">
            <StaticMapClient center={location} markers={[location]} heightPx={180} />
          </div>
        )}

        {state === "waitlisted" ? (
          <Link
            className="border-border text-foreground mt-6 inline-flex h-12 items-center justify-center rounded-full border px-6 text-sm font-semibold transition-transform active:scale-[0.98]"
            href="/"
          >
            Back to home
          </Link>
        ) : state !== "active" ? (
          <Link
            className="border-border text-foreground mt-6 inline-flex h-12 items-center justify-center rounded-full border px-6 text-sm font-semibold transition-transform active:scale-[0.98]"
            href="/me"
            transitionTypes={["nav-forward"]}
          >
            Back to home
          </Link>
        ) : (
          <Link
            className="bg-primary text-primary-foreground mt-6 inline-flex h-12 items-center justify-center rounded-full px-6 text-sm font-semibold transition-transform active:scale-[0.98]"
            href="/me"
            transitionTypes={["nav-forward"]}
          >
            View my deliveries
          </Link>
        )}
      </Card>
    </main>
  );
}
