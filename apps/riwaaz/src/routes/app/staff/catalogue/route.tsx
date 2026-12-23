import { ConsoleLink, useConsoleRouter } from "@foundry/ui/admin/router";
import { tabClassName } from "@foundry/ui/admin/search-tabs";
import { createFileRoute, Outlet } from "@tanstack/react-router";

const CAT = "/app/staff/catalogue";
const TABS = [
  { to: CAT, label: "Products" },
  { to: `${CAT}/categories`, label: "Categories" },
];

export const Route = createFileRoute("/app/staff/catalogue")({ component: CatalogueLayout });

function CatalogueLayout() {
  const pathname = useConsoleRouter().usePathname();
  // The index tab comes first and its path prefixes the other, so the last match wins.
  const current = TABS.filter((t) => pathname === t.to || pathname.startsWith(`${t.to}/`)).at(-1);
  return (
    <>
      <nav aria-label="Catalogue" className="flex gap-1 overflow-x-auto px-3 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <ConsoleLink key={t.to} to={t.to} aria-current={t === current ? "page" : undefined} data-active={t === current} className={tabClassName}>
            {t.label}
          </ConsoleLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
