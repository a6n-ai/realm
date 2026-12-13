import { cn } from "@foundry/ui/cn";
import { Input } from "@foundry/ui/input";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { byCategory, DishList } from "../../components/catalog/parts";
import { PAGE, Pill, SplitTitle } from "../../components/home/parts";
import { matchesDish } from "../../lib/catalog/dish-search";
import { dishListFn } from "../../lib/catalog/public.fns";
import { type DishSearch, dishSearchSchema } from "../../lib/catalog/schemas";
import { breadcrumbs, pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

const TITLE = "All dishes and their ingredients - Gharka";

export const Route = createFileRoute("/_public/dishes/")({
  validateSearch: (search): DishSearch => dishSearchSchema.parse(search),
  loader: async () => {
    const [urls, list] = await Promise.all([getSiteUrls(), dishListFn()]);
    return { ...urls, ...list };
  },
  staleTime: 60_000,
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const head = pageHead({
      title: TITLE,
      description: `${loaderData.dishes.length} home-style Indian dishes we cook in Dubai, each with its full ingredient list and nutrition.`,
      path: "/dishes",
      publicUrl: loaderData.publicUrl,
    });
    return { ...head, scripts: [breadcrumbs(loaderData.publicUrl, [["Home", "/"], ["Dishes", "/dishes"]])] };
  },
  component: Dishes,
});

function Dishes() {
  const { dishes, plans } = Route.useLoaderData();
  const { q = "", plan, meal, veg } = Route.useSearch();
  const navigate = Route.useNavigate();
  // While the box is in use it holds its own text, so typing never waits for the address bar;
  // otherwise it shows the address, which a nav link or Back can change.
  const [typed, setTyped] = useState<string>();
  const text = typed ?? q;
  const results = useRef<HTMLDivElement>(null);
  const set = (next: Partial<DishSearch>) => {
    // A shorter list must not leave the reader looking at the footer.
    if (results.current && results.current.getBoundingClientRect().top < 0) results.current.scrollIntoView();
    void navigate({ search: (s) => ({ ...s, ...next }), replace: true, resetScroll: false });
  };

  const shown = dishes.filter((d) => matchesDish(d, { q: text, plan, meal, veg }));
  const groups = byCategory(shown);

  return (
    <main className={cn(PAGE, "pb-16")}>
      <header className="max-w-3xl pt-6 pb-3 lg:pt-12">
        <SplitTitle as="h1" lead="Every dish" rest="and what goes in it" />
        <p className="mt-3 type-body text-muted-foreground">Search by dish or by ingredient. Open a dish for its nutrition on each plan.</p>
      </header>

      <div className="sticky top-0 z-20 -mx-5 flex flex-col gap-2 border-b border-border bg-background/90 px-5 py-3 backdrop-blur-xl sm:-mx-8 sm:px-8 xl:-mx-20 xl:px-20 [@media(prefers-reduced-transparency:reduce)]:bg-background">
        <div className="flex gap-2">
          <Input
            type="search"
            aria-label="Search dishes or ingredients"
            placeholder="Paneer, ragi, dal"
            value={text}
            maxLength={60}
            onFocus={() => setTyped(q)}
            onBlur={() => setTyped(undefined)}
            onChange={(e) => {
              setTyped(e.target.value);
              set({ q: e.target.value || undefined });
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
            {byCategory(dishes).map((g) => (
              <Pill key={g.key} selected={meal === g.key} onClick={() => set({ meal: g.key })}>
                {g.label}
              </Pill>
            ))}
          </div>
        </div>
      </div>

      <div ref={results}>
        <p aria-live="polite" className="pt-4 type-caption text-muted-foreground">
          {shown.length} of {dishes.length} dishes
        </p>
        {groups.map((g) => (
          <section key={g.key} aria-label={g.label} className="pt-8">
            <h2 className="pb-4 type-h2 font-bold">{g.label}</h2>
            <DishList dishes={g.dishes} plan={plan} />
          </section>
        ))}
        {!shown.length && (
          <div className="py-16 text-center">
            <p className="type-body">No dish matches.</p>
            <div className="mt-3">
              <Pill
                onClick={() => {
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
