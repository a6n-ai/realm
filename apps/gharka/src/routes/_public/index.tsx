import { buttonVariants } from "@foundry/ui/button";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

const layout = getRouteApi("/_public");
const UNDECIDED = ["Menu", "Prices", "Areas", "Start date"];

function Home() {
  const { appUrl } = layout.useLoaderData();
  return (
    <main data-page="public-home" className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-16">
      <p className="font-mono text-caption uppercase tracking-[0.2em] text-muted-foreground">Coming soon</p>
      <h1 className="mt-3 border-b-4 border-double border-foreground/80 pb-4 text-display-hero font-bold leading-[0.85] tracking-[-0.06em]">
        Gharka
      </h1>
      <div className="grid gap-12 pt-8 lg:grid-cols-12 lg:gap-8 lg:pt-12">
        <section className="lg:col-span-7">
          <p className="max-w-xl text-balance text-display-s font-medium leading-tight tracking-tight">
            A meal subscription. The table is still being set.
          </p>
          <p className="mt-5 max-w-md text-lede text-muted-foreground">
            There is nothing to order yet. You can create an account now; it does not start a subscription.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href={new URL("/signup", appUrl).href} className={buttonVariants({ size: "lg", className: "h-11 px-5" })}>
              Create an account
            </a>
            <a href={new URL("/login", appUrl).href} className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 px-5" })}>
              Sign in
            </a>
          </div>
        </section>
        <section aria-labelledby="card-title" className="border border-foreground/60 p-1.5 lg:col-span-5 lg:self-start lg:rotate-1">
          <div className="border border-border px-5 py-6 sm:px-7">
            <h2 id="card-title" className="text-center font-mono text-caption uppercase tracking-[0.2em]">
              The card so far
            </h2>
            <dl className="mt-6 grid gap-5">
              {UNDECIDED.map((item) => (
                <div key={item} className="flex items-baseline gap-2">
                  <dt className="flex flex-1 items-baseline gap-2 text-title-3 after:flex-1 after:border-b after:border-dotted after:border-muted-foreground/60 after:content-['']">
                    {item}
                  </dt>
                  <dd className="font-mono text-caption text-muted-foreground">to be announced</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </div>
    </main>
  );
}

export const Route = createFileRoute("/_public/")({
  loader: () => getSiteUrls(),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    loaderData
      ? pageHead({ title: "Gharka - coming soon", description: "Gharka is a new meal subscription. Coming soon.", path: "/", publicUrl: loaderData.publicUrl })
      : {},
  component: Home,
});
