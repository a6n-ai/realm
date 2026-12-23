import { ConsoleLink } from "@foundry/ui/admin/router";
import { Badge } from "@foundry/ui/admin/badge";
import { ChevronRightIcon, type LucideIcon } from "lucide-react";

export type ListRow = { label: string; sub: string; count: number; to: string; icon: LucideIcon };

// A titled card of divided rows. A row with nothing waiting says so instead of linking.
export function ListCard({ title, rows }: { title: string; rows: ListRow[] }) {
  if (!rows.length) return null;
  const open = rows.filter((r) => r.count > 0).length;
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <header className="border-b px-4 py-3">
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="text-xs text-muted-foreground">{open ? `${open} of ${rows.length} areas have work` : "Nothing is waiting"}</p>
      </header>
      <ul className="divide-y">
        {rows.map(({ label, sub, count, to, icon: Icon }) => {
          const body = (
            <>
              <Icon aria-hidden strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" />
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-medium">{count > 0 ? `${count} ${label}` : label}</span>
                <span className="truncate text-xs text-muted-foreground">{sub}</span>
              </span>
              {count > 0 ? <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" /> : <Badge variant="secondary">Clear</Badge>}
            </>
          );
          const row = "flex items-center gap-3 px-4 py-3";
          return (
            <li key={label}>
              {count > 0 ? (
                <ConsoleLink to={to} className={`${row} outline-none transition-colors hover:bg-muted focus-visible:bg-muted`}>
                  {body}
                </ConsoleLink>
              ) : (
                <div className={row}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
