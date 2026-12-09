import { createFileRoute } from "@tanstack/react-router";
import { FounderView } from "@/components/marketing/founder-view";
import { SITE_NAME } from "@/lib/brand";
import { FOUNDER } from "@/lib/marketing/content";
import { pageHead } from "@/lib/marketing/page-head";

export const Route = createFileRoute("/_marketing/founder")({
  head: () =>
    pageHead({
      title: `Meet ${FOUNDER.name} · ${SITE_NAME}`,
      description: `Meet ${FOUNDER.name} (${FOUNDER.short}), founder of ${SITE_NAME} and ${FOUNDER.role.toLowerCase()}.`,
      path: "/founder",
    }),
  component: FounderView,
});
