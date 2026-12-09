import { createFileRoute } from "@tanstack/react-router";
import { ClassSection } from "@/components/marketing/class-section";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";
import { loadClassSection } from "../../lib/marketing.fns";

export const Route = createFileRoute("/_marketing/families")({
  loader: () => loadClassSection({ data: "families" }),
  head: () => pageHead({ title: `Families & Adults · ${SITE_NAME}`, description: "Workshops, crafting, making, community.", path: "/families" }),
  component: function FamiliesPage() {
    const { classes } = Route.useLoaderData();
    return (
      <InteriorPage
        kicker="Families & Adults"
        title="Come after work. Make something."
        body="Workshops, crafting, making, community. Drink included on Wednesday nights. From S$58."
        cta="See adult sessions"
        href="/whats-on"
      >
        <ClassSection eyebrow="For families & grown-ups" title="Make something together." classes={classes} />
      </InteriorPage>
    );
  },
});
