import { createFileRoute } from "@tanstack/react-router";
import { ClassSection } from "@/components/marketing/class-section";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";
import { loadClassSection } from "../../lib/marketing.fns";

export const Route = createFileRoute("/_marketing/kids")({
  loader: () => loadClassSection({ data: "kids" }),
  head: () => pageHead({ title: `Kids · ${SITE_NAME}`, description: "Science, making, camps and after-school.", path: "/kids" }),
  component: function KidsPage() {
    const { classes } = Route.useLoaderData();
    return (
      <InteriorPage
        kicker="Kids"
        title="Build a machine out of cardboard."
        body="Science, making, camps and after-school. Take it home. Age 5–12, drop-off."
        cta="See kids sessions"
        href="/whats-on"
      >
        <ClassSection eyebrow="For curious kids" title="Pick a class." classes={classes} />
      </InteriorPage>
    );
  },
});
