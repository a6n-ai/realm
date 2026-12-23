import { Button } from "@foundry/ui/admin/button";
import { FilterMenu } from "@foundry/ui/admin/filter-menu";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { ListFilterIcon } from "lucide-react";
import type { ReactNode } from "react";

export type Facet = { key: string; label: string; options: { value: string; label: string }[] };

/** Search and filter above a list, both kept in the URL. Without `facets` the filter waits disabled, as while loading. */
export function ListToolbar({ placeholder, facets, children }: { placeholder: string; facets?: Facet[]; children?: ReactNode }) {
  const router = useConsoleRouter();
  const search = router.useSearch();
  const navigate = router.useNavigate();
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  return (
    <Toolbar
      search={<SearchInput value={q} onChange={setQ} placeholder={placeholder} />}
      filters={
        facets ? (
          <FilterMenu value={search} onChange={(next) => navigate({ search: next, replace: true })} facets={facets} />
        ) : (
          <Button variant="outline" prefix={<ListFilterIcon />} disabled>
            Filter
          </Button>
        )
      }
    >
      {children}
    </Toolbar>
  );
}
