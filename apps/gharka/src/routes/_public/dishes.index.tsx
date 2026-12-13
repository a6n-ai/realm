import { cn } from "@foundry/ui/cn";
import { Input } from "@foundry/ui/input";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { byCategory, DishList } from "../../components/catalog/parts";
import { PAGE, Pill, SplitTitle } from "../../components/home/parts";
import { ingredientsFor } from "../../lib/catalog/public";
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
  const { q = "", plan, veg } = Route.useSearch();
  const navigate = Route.useNavigate();
  // The box keeps its own value so typing never waits for the address bar.
  const [text, setText] = useState(q);
  const set = (next: Partial<DishSearch>) => void navigate({ search: (s) => ({ ...s, ...next }), replace: true, resetScroll: false });

  const needle = text.trim().toLowerCase();
  const shown = dishes.filter(
    (d) =>
      (!plan || d.planKeys.includes(plan)) &&
      (!veg || d.veg) &&
      (!needle || d.name.toLowerCase().includes(needle) || ingredientsFor(d, plan).some((i) => i.toLowerCase().includes(needle))),
  );
  const groups = byCategory(shown);

  return (
    <main className={cn(PAGE, "pb-16")}>
      <header className="max-w-3xl pt-6 lg:pt-12">
        <SplitTitle as="h1" lead="Every dish" rest="and what goes in it" />
        <p className="mt-3 type-body text-muted-foreground">Search by dish or by ingredient. Open a dish for its nutrition on each plan.</p>
      </header>

      <div role="group" aria-label="Plan" className="mt-6 flex gap-2 overflow-x-auto pb-1">
        <Pill selected={!plan} onClick={() => set({ plan: undefined })}>
          All plans
        </Pill>
        {plans.map((p) => (
          <Pill key={p.key} selected={plan === p.key} onClick={() => set({ plan: p.key })}>
            {p.name}
          </Pill>
        ))}
      </div>

      <div className="sticky top-0 z-10 -mx-5 mt-3 flex flex-col gap-2 border-b border-border bg-background/85 px-5 py-3 backdrop-blur-xl sm:-mx-8 sm:px-8 xl:-mx-20 xl:px-20 [@media(prefers-reduced-transparency:reduce)]:bg-background">
        <div className="flex gap-2">
          <Input
            type="search"
            aria-label="Search dishes or ingredients"
            placeholder="Paneer, ragi, dal"
            value={text}
            maxLength={60}
            onChange={(e) => {
              setText(e.target.value);
              set({ q: e.target.value || undefined });
            }}
            className="h-11 max-w-md bg-card"
          />
          <Pill selected={Boolean(veg)} onClick={() => set({ veg: veg ? undefined : true })}>
            Veg only
          </Pill>
        </div>
        <nav aria-label="Meals" className="flex gap-4 overflow-x-auto">
          {groups.map((g) => (
            <a key={g.key} href={`#${g.key}`} className="inline-flex min-h-9 shrink-0 items-center rounded-sm type-label text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
              {g.label}
            </a>
          ))}
        </nav>
      </div>

      <p aria-live="polite" className="pt-4 type-caption text-muted-foreground">
        {shown.length} of {dishes.length} dishes
      </p>
      {groups.map((g) => (
        <section key={g.key} id={g.key} aria-label={g.label} className="scroll-mt-32 pt-8">
          <h2 className="pb-3 type-h2 font-bold">{g.label}</h2>
          <DishList dishes={g.dishes} plan={plan} />
        </section>
      ))}
      {!shown.length && (
        <div className="py-16 text-center">
          <p className="type-body">No dish matches.</p>
          <div className="mt-3">
            <Pill
              onClick={() => {
                setText("");
                set({ q: undefined, plan: undefined, veg: undefined });
              }}
            >
              Show all dishes
            </Pill>
          </div>
        </div>
      )}
    </main>
  );
}
