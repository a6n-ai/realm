import { createFileRoute } from "@tanstack/react-router";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SITE_NAME } from "@/lib/brand";
import { pageHead } from "@/lib/marketing/page-head";

export const Route = createFileRoute("/_marketing/community")({
  head: () =>
    pageHead({
      title: `Community · ${SITE_NAME}`,
      description: "Evening sessions, new workshops, and the occasional nature walk.",
      path: "/community",
    }),
  component: CommunityPage,
});

function CommunityPage() {
  return (
    <InteriorPage
      kicker="09 / There's a group chat."
      title="There's a group chat."
      body="Evening sessions, new workshops, and the occasional nature walk. WhatsApp or email."
      cta="Join the community"
      href="/#community"
    />
  );
}
