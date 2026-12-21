import { cn } from "@foundry/ui/cn";
import { Input } from "@foundry/ui/input";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { DishSections, Pages } from "../../components/catalog/parts";
import { PAGE, Pill, SplitTitle } from "../../components/home/parts";
import { dishListFn } from "../../lib/catalog/public.fns";
import { type DishSearch, dishSearchSchema } from "../../lib/catalog/schemas";
import { breadcrumbs, pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/dishes/")({
  validateSearch: (search): DishSearch => dishSearchSchema.parse(search),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [urls, list] = await Promise.all([getSiteUrls(), dishListFn({ data: deps })]);
    // A meal's pages are pages of their own. A search, a plan or "veg only" is a view of them.
    const meal = deps.q || deps.plan || deps.veg ? undefined : list.meals.find((m) => m.key === deps.meal);
    return { ...urls, ...list, canonicalMeal: meal };
  },
  staleTime: 10_000,
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { canonicalMeal: meal, page, all, publicUrl } = loaderData;
    const onPage = meal && page > 1 ? `, page ${page}` : "";
    const head = pageHead({
      title: meal ? `${meal.label} dishes and their ingredients${onPage} - Gharka` : "All dishes and their ingredients - Gharka",
      description: meal
        ? `Home-style Indian ${meal.label.toLowerCase()} dishes we cook in Dubai, each with its full ingredient list and nutrition${onPage}.`
        : `${all} home-style Indian dishes we cook in Dubai, each with its full ingredient list and nutrition.`,
      path: meal ? `/dishes?meal=${meal.key}${page > 1 ? `&page=${page}` : ""}` : "/dishes",
      publicUrl,
    });
    return { ...head, scripts: [breadcrumbs(publicUrl, [["Home", "/"], ["Dishes", "/dishes"]])] };
  },
  component: Dishes,
});

function Dishes() {
  const { plans, meals, all, total, page, pages, overview, sections } = Route.useLoaderData();
  const search = Route.useSearch();
  const { q = "", plan, meal, veg } = search;
  const navigate = Route.useNavigate();
  // While the box is in use it holds its own text, so typing never waits for the server;
  // otherwise it shows the address, which a nav link or Back can change.
  const [typed, setTyped] = useState<string>();
  const results = useRef<HTMLDivElement>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  const set = (next: Partial<DishSearch>) => {
    // A shorter list must not leave the reader looking at the footer.
    if (results.current && results.current.getBoundingClientRect().top < 0) results.current.scrollIntoView();
    // Changing a filter starts again at the first page.
    void navigate({ search: (s) => ({ ...s, page: undefined, ...next }), replace: true, resetScroll: false });
  };

  return (
    <main className={cn(PAGE, "pb-16")}>
      <header className="max-w-3xl pt-6 pb-3 lg:pt-12">
        <SplitTitle as="h1" lead="Every dish" rest="and what goes in it" />
        <p className="mt-3 type-body text-muted-foreground">Search by dish or by ingredient. Open a dish for its nutrition on each plan.</p>
      </header>

      {/* On a phone the search row scrolls away, so only the plan and meal chips stay on screen. */}
      <div className="sticky top-0 z-20 max-sm:-top-14 -mx-5 flex flex-col gap-2 border-b border-border bg-background/90 px-5 py-3 backdrop-blur-xl sm:-mx-8 sm:px-8 xl:-mx-20 xl:px-20 [@media(prefers-reduced-transparency:reduce)]:bg-background">
        <div className="flex gap-2">
          <Input
            type="search"
            aria-label="Search dishes or ingredients"
            placeholder="Paneer, ragi, dal"
            value={typed ?? q}
            maxLength={60}
            onFocus={() => setTyped(q)}
            onBlur={() => setTyped(undefined)}
            onChange={(e) => {
              const next = e.target.value;
              setTyped(next);
              clearTimeout(wait.current);
              wait.current = setTimeout(() => set({ q: next || undefined }), 250);
            }}
            className="h-11 max-w-md min-w-0 flex-1 bg-card"
          />
          <Pill selected={Boolean(veg)} onClick={() => set({ veg: veg ? undefined : true })}>
            Veg only
          </Pill>
        </div>
        <div className="flex gap-2 overflow-x-auto p-0.5">
          <select
            aria-label="Plan"
            value={plan ?? ""}
            onChange={(e) => set({ plan: e.target.value || undefined })}
            className={cn("min-h-11 shrink-0 rounded-full border px-4 type-label font-medium focus-visible:outline-2 focus-visible:outline-ring", plan ? "border-ink bg-ink text-cream" : "border-border bg-card")}
          >
            <option value="">All plans</option>
            {plans.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
          <div role="group" aria-label="Meal" className="flex gap-2">
            <Pill selected={!meal} onClick={() => set({ meal: undefined })}>
              All meals
            </Pill>
            {meals.map((g) => (
              <Pill key={g.key} selected={meal === g.key} onClick={() => set({ meal: g.key })}>
                {g.label}
              </Pill>
            ))}
          </div>
        </div>
      </div>

      <div ref={results} id="results" className="scroll-mt-36">
        <p aria-live="polite" className="pt-4 type-caption text-muted-foreground tabular-nums">
          {total} of {all} dishes{pages > 1 && `, page ${page} of ${pages}`}
        </p>
        <DishSections sections={sections} plan={plan} veg={veg} title={(label) => label} see={overview} />
        <Pages search={search} page={page} pages={pages} />
        {!total && (
          <div className="py-16 text-center">
            <p className="type-body">No dish matches.</p>
            <div className="mt-3">
              <Pill
                onClick={() => {
                  clearTimeout(wait.current);
                  setTyped(undefined);
                  set({ q: undefined, plan: undefined, meal: undefined, veg: undefined });
                }}
              >
                Show all dishes
              </Pill>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
