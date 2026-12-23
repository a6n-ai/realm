import { createFileRoute } from "@tanstack/react-router";
import { PublicArticle } from "../../components/public-article";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/privacy")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    loaderData
      ? pageHead({ title: "Privacy - Gharka", description: "Gharka privacy policy. Final legal text is pending.", path: "/privacy", publicUrl: loaderData.publicUrl })
      : {},
  component: () => (
    <PublicArticle label="Placeholder" title="Privacy">
      <p className="text-foreground">Final legal text is pending.</p>
      <p>Gharka has not published its privacy policy yet. This page is a placeholder and is not that policy.</p>
    </PublicArticle>
  ),
});
