import { Button } from "@foundry/ui/admin/button";
import { FilterMenu } from "@foundry/ui/admin/filter-menu";
import { type FilterPill, FilterPills } from "@foundry/ui/admin/filter-pills";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { ListFilterIcon } from "lucide-react";
import type { ReactNode } from "react";

export type Facet = { key: string; label: string; options: { value: string; label: string }[] };

/** Views of the list, kept in the URL under `param`. The first option shows when the URL names none. */
export type Views = { param: string; label: string; options: FilterPill[]; more?: FilterPill[] };

/** Search, views and filter above a list, all kept in the URL. Without `facets` the filter waits disabled, as while loading; `filterless` lists have none. */
export function ListToolbar({ placeholder, views, facets, filterless, children }: { placeholder: string; views?: Views; facets?: Facet[]; filterless?: boolean; children?: ReactNode }) {
  const router = useConsoleRouter();
  const search = router.useSearch();
  const navigate = router.useNavigate();
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  const filter = facets ? (
    <FilterMenu value={search} onChange={(next) => navigate({ search: next, replace: true })} facets={facets} />
  ) : (
    <Button variant="outline" prefix={<ListFilterIcon />} disabled>
      Filter
    </Button>
  );
  const show = (param: string, value: string) => navigate({ search: { ...search, [param]: value, page: undefined } });
  return (
    <Toolbar
      search={<SearchInput value={q} onChange={setQ} placeholder={placeholder} />}
      filters={
        <>
          {views ? (
            <FilterPills
              label={views.label}
              pills={views.options}
              more={views.more}
              value={String(search[views.param] ?? views.options[0].value)}
              onChange={(value) => show(views.param, value)}
            />
          ) : null}
          {filterless ? null : filter}
        </>
      }
    >
      {children}
    </Toolbar>
  );
}
