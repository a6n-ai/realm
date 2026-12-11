"use client";

import { SearchXIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@foundry/ui/button";
import { EmptyState, SearchInput } from "@/components/ds";
import { SettingsColumns, SettingsGroup, SettingsRow } from "../settings/_components/grouped-list";
import { IconTile } from "../settings/_components/icon-tile";
import { catalogGroups } from "./catalog-groups";

// The Settings directory's search, over the catalog rows.
export function CatalogDirectory() {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = catalogGroups()
    .map((g) => ({ ...g, rows: g.rows.filter((r) => `${r.label} ${r.description}`.toLowerCase().includes(q)) }))
    .filter((g) => g.rows.length);

  return (
    <div className="flex flex-col gap-6">
      <div className="max-w-sm">
        <SearchInput value={query} onChange={setQuery} placeholder="Search catalog" />
      </div>
      {visible.length === 0 ? (
        <EmptyState
          icon={SearchXIcon}
          message={`Nothing matches "${query.trim()}".`}
          action={
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>
              Clear search
            </Button>
          }
        />
      ) : (
        <SettingsColumns>
          {visible.map((g) => (
            <SettingsGroup key={g.title} title={g.title}>
              {g.rows.map((r) => (
                <SettingsRow key={r.key} href={`/dashboard/catalog/${r.key}`} tile={<IconTile icon={r.icon} tone={r.tone} />} label={r.label} description={r.description} />
              ))}
            </SettingsGroup>
          ))}
        </SettingsColumns>
      )}
    </div>
  );
}
