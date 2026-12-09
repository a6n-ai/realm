import { createFileRoute } from "@tanstack/react-router";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";

export const Route = createFileRoute("/_marketing/faq")({
  head: () =>
    pageHead({
      title: `FAQ · ${SITE_NAME}`,
      description: "Caretakers join free. Wheelchair-accessible sessions. Move, snack or take a break.",
      path: "/faq",
    }),
  component: FaqPage,
});

function FaqPage() {
  return (
    <InteriorPage
      kicker="FAQ"
      title="How we make this work."
      body="Caretakers join free. Wheelchair-accessible sessions. Move, snack or take a break whenever you need. PayNow accepted."
      cta="Book an experience"
    />
  );
}
