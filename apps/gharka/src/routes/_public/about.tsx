import { createFileRoute } from "@tanstack/react-router";
import { KITCHEN, LEDE } from "../../components/home/content";
import { PublicArticle } from "../../components/public-article";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/about")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    loaderData
      ? pageHead({ title: "About - Gharka", description: LEDE, path: "/about", publicUrl: loaderData.publicUrl })
      : {},
  component: () => (
    <PublicArticle label="Our kitchen" title="About Gharka">
      <p className="text-foreground">{LEDE}</p>
      <p>{KITCHEN}</p>
    </PublicArticle>
  ),
});
