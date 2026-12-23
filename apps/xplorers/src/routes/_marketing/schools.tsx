import { createFileRoute } from "@tanstack/react-router";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";

export const Route = createFileRoute("/_marketing/schools")({
  head: () =>
    pageHead({
      title: `Schools & Companies · ${SITE_NAME}`,
      description: "Custom workshops and team experiences. School programmes run under Science Wing.",
      path: "/schools",
    }),
  component: SchoolsPage,
});

function SchoolsPage() {
  return (
    <InteriorPage
      kicker="08 / School programmes run under Science Wing"
      title="Something for teams too."
      body="Custom workshops and team experiences. Schools, corporate workshops, one structure, two hours."
      cta="Work with us"
    />
  );
}
