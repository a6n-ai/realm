import { createFileRoute } from "@tanstack/react-router";
import { GlobalPriceTable } from "@/components/marketing/global-price-table";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SectionHeading } from "@/components/marketing/ui";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";
import { loadPriceTable } from "../../lib/marketing.fns";

export const Route = createFileRoute("/_marketing/membership")({
  loader: () => loadPriceTable(),
  head: () => pageHead({ title: `Membership · ${SITE_NAME}`, description: "Come back. Pick a bench. Open to everyone.", path: "/membership" }),
  component: function MembershipPage() {
    const { rows } = Route.useLoaderData();
    return (
      <InteriorPage
        kicker="Membership"
        title="Come as you are."
        body="Drop in to Kids Club by the hour. Evening sessions for adults. No curriculum. Repeat as needed."
        cta="See what's on"
        href="/whats-on"
      >
        <section className="xl-wrap xl-section">
          <SectionHeading eyebrow="Plan your visit" title="Simple prices. Plenty to discover." size="md" />
          <div className="xl-band" style={{ marginTop: 28 }}>
            <GlobalPriceTable rows={rows} />
          </div>
        </section>
      </InteriorPage>
    );
  },
});
