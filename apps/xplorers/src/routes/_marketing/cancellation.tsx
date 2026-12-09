import { createFileRoute } from "@tanstack/react-router";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";

export const Route = createFileRoute("/_marketing/cancellation")({
  head: () =>
    pageHead({
      title: `Cancellation · ${SITE_NAME}`,
      description: "How to move or cancel a booked session.",
      path: "/cancellation",
      noIndex: true,
    }),
  component: CancellationPage,
});

function CancellationPage() {
  return (
    <InteriorPage
      kicker="Cancellation policy"
      title="Move the date if you need."
      body="Write to us before the session. We will move you or hold the fee as studio credit. Same-day no-shows are charged."
      cta="Email us"
      href="mailto:hello@xplorers.life"
    />
  );
}
