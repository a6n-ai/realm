import { createFileRoute } from "@tanstack/react-router";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";

export const Route = createFileRoute("/_marketing/privacy")({
  head: () =>
    pageHead({
      title: `Privacy · ${SITE_NAME}`,
      description: "How Xplorers holds your details.",
      path: "/privacy",
      noIndex: true,
    }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <InteriorPage
      kicker="Privacy"
      title="Your details stay with us."
      body="We use your email or WhatsApp to send session times. We do not sell lists. Ask us to delete a record and we will."
      cta="Say hello"
    />
  );
}
