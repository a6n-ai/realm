import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link } from "@tanstack/react-router";
import { KITCHEN, LEDE, PLANS, STATS, STEPS } from "../../components/home/content";
import { PublicArticle } from "../../components/public-article";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

const HEADING = "mt-6 border-t border-ink/15 pt-6 type-h3 font-semibold text-foreground";
const INLINE = "inline-block min-h-6 rounded-sm font-medium text-foreground underline underline-offset-4 hover:text-brand focus-visible:outline-2 focus-visible:outline-ring";

function About() {
  return (
    <PublicArticle label="Our kitchen" title="About Gharka">
      <p className="text-foreground">{LEDE}</p>
      <p>{KITCHEN}</p>

      <h2 className={HEADING}>How it works</h2>
      <ol className="grid gap-3">
        {STEPS.map((s) => (
          <li key={s.title}>
            <h3 className="font-semibold text-foreground">{s.title}</h3>
            <p>{s.body}</p>
          </li>
        ))}
      </ol>

      <h2 className={HEADING}>What we cook</h2>
      <ul className="grid grid-cols-2 gap-4">
        {STATS.map((s) => (
          <li key={s.label}>
            <span className="block type-h3 font-semibold text-foreground tabular-nums">{s.value}</span>
            {s.label}
          </li>
        ))}
      </ul>
      <p>
        <Link to="/dishes" className={INLINE}>
          See every dish and what goes in it
        </Link>
      </p>

      <h2 className={HEADING}>The plans</h2>
      <ul className="grid gap-3">
        {PLANS.map((p) => (
          <li key={p.id}>
            <Link to="/plans" hash={p.id} className={INLINE}>
              {p.name}
            </Link>
            <p>{p.blurb}</p>
          </li>
        ))}
      </ul>
      <Link data-cta to="/plan" className={cn(buttonVariants({ size: "lg" }), "mt-4 h-12 justify-self-start rounded-full px-6")}>
        Build your plan
      </Link>
    </PublicArticle>
  );
}

export const Route = createFileRoute("/_public/about")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    loaderData
      ? pageHead({ title: "About - Gharka", description: LEDE, path: "/about", publicUrl: loaderData.publicUrl })
      : {},
  component: About,
});
