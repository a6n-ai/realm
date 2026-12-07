import { createFileRoute } from "@tanstack/react-router";
import { PublicArticle } from "../../components/public-article";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/about")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    loaderData
      ? pageHead({ title: "About - Gharka", description: "About Gharka, a new meal subscription.", path: "/about", publicUrl: loaderData.publicUrl })
      : {},
  component: () => (
    <PublicArticle label="Coming soon" title="About Gharka">
      <p className="text-foreground">Gharka is a new meal subscription.</p>
      <p>We are still setting it up, so there is no menu, price or service area to show yet.</p>
      <p>This is placeholder text. It will be replaced when there is more to say.</p>
    </PublicArticle>
  ),
});
