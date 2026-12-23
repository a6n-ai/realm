import { createFileRoute } from "@tanstack/react-router";
import { PublicArticle } from "../../components/public-article";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/terms")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    loaderData
      ? pageHead({ title: "Terms - Gharka", description: "Gharka terms of use. Final legal text is pending.", path: "/terms", publicUrl: loaderData.publicUrl })
      : {},
  component: () => (
    <PublicArticle label="Placeholder" title="Terms">
      <p className="text-foreground">Final legal text is pending.</p>
      <p>Gharka has not published its terms yet. This page is a placeholder and is not those terms.</p>
    </PublicArticle>
  ),
});
