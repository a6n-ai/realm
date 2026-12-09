import { createFileRoute } from "@tanstack/react-router";
import { InteriorPage } from "@/components/marketing/interior-page";
import { SITE_NAME } from "@/lib/brand";
import { CONTACT } from "@/lib/marketing/content";
import { pageHead } from "@/lib/marketing/page-head";

export const Route = createFileRoute("/_marketing/contact")({
  validateSearch: (search: Record<string, unknown>): { class?: string } => ({ class: typeof search.class === "string" && search.class ? search.class : undefined }),
  head: () =>
    pageHead({
      title: `Contact · ${SITE_NAME}`,
      description: "Book an experience or ask about a birthday, school, or team session.",
      path: "/contact",
    }),
  component: function ContactPage() {
    const { class: className } = Route.useSearch();
    const subject = className ? `?subject=${encodeURIComponent(`Enquiry: ${className}`)}` : "";
    return (
      <InteriorPage
        kicker="Say hello"
        title={className ? `Ask about ${className}.` : "Book an experience."}
        body={`Email ${CONTACT.email} or WhatsApp us. Tell us the age, the day, and what you want to make.`}
        cta="Email us"
        href={`mailto:${CONTACT.email}${subject}`}
      />
    );
  },
});
