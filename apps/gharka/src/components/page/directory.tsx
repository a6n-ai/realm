import { ConsoleLink } from "@foundry/console/router";
import { Input } from "@foundry/ui/input";
import { ChevronRightIcon, type LucideIcon, SearchXIcon } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "./empty-state";

// TiffinGrab's settings list: titled groups of rows, a coloured icon tile each, two columns when wide.
// The tile colours name categories, so they stay the same in both themes (same set as TiffinGrab's).
const TONES = {
  gray: "bg-zinc-500 dark:bg-zinc-600",
  red: "bg-red-500 dark:bg-red-600",
  orange: "bg-orange-500 dark:bg-orange-600",
  green: "bg-green-600 dark:bg-green-700",
  teal: "bg-teal-600 dark:bg-teal-700",
  sky: "bg-sky-500 dark:bg-sky-600",
  blue: "bg-blue-600 dark:bg-blue-700",
  indigo: "bg-indigo-500 dark:bg-indigo-600",
  pink: "bg-pink-500 dark:bg-pink-600",
} as const;

export type DirectoryItem = { label: string; description: string; to: string; icon: LucideIcon; tone: keyof typeof TONES; hidden?: boolean };
export type DirectoryGroup = { title: string; items: DirectoryItem[] };

export function Directory({ groups, search }: { groups: DirectoryGroup[]; search: string }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.hidden && `${i.label} ${i.description}`.toLowerCase().includes(q)) }))
    .filter((g) => g.items.length);
  return (
    <div className="grid grid-cols-1 gap-6 px-4 pb-8">
      <Input type="search" aria-label={search} placeholder={search} className="max-w-sm" value={query} onChange={(e) => setQuery(e.target.value)} />
      {visible.length === 0 ? (
        <EmptyState icon={SearchXIcon} title="Nothing matches" description={`No entry matches "${query.trim()}".`} />
      ) : (
        <div className="gap-6 lg:columns-2">
          {visible.map((g) => (
            <section key={g.title} aria-label={g.title} className="mb-6 flex break-inside-avoid flex-col gap-2 last:mb-0">
              <h2 className="px-1 text-xs font-medium text-muted-foreground">{g.title}</h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {g.items.map((i) => (
                  <li key={i.label}>
                    <ConsoleLink to={i.to} className="flex items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-muted focus-visible:bg-muted">
                      <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg text-white ${TONES[i.tone]}`}>
                        <i.icon className="size-4" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-sm font-medium">{i.label}</span>
                        <span className="truncate text-xs text-muted-foreground">{i.description}</span>
                      </span>
                      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    </ConsoleLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
