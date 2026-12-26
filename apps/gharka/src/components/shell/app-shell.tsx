import { activeItem, type NavGroup, type NavItem } from "@foundry/ui/admin/nav";
import { ConsoleLink } from "@foundry/ui/admin/router";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from "@foundry/ui/sidebar";
// The sidebar answers the click, so it reads the location being loaded, not the router adapter's rendered path.
import { useLocation } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { SECTION_ICONS } from "../nav";

// Off canvas the sidebar is only moved out of view, so take it out of the tab order too.
function Panel({ children }: { children: ReactNode }) {
  const { state, isMobile } = useSidebar();
  return (
    <Sidebar collapsible="offcanvas" inert={!isMobile && state === "collapsed"}>
      {children}
    </Sidebar>
  );
}

function CloseOnNavigate() {
  const pathname = useLocation().pathname;
  const { setOpenMobile } = useSidebar();
  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);
  return null;
}

const ROW = "h-9 text-sm text-muted-foreground hover:text-foreground data-[active=true]:bg-sidebar-foreground/12 data-[active=true]:font-medium data-[active=true]:text-foreground";

function Row({ item, current }: { item: NavItem; current: boolean }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={current} className={ROW} render={<ConsoleLink to={item.to} aria-current={current ? "page" : undefined} />}>
        {item.icon ? <item.icon strokeWidth={1.5} /> : null}
        <span>{item.label}</span>
      </SidebarMenuButton>
      {item.badge != null ? <SidebarMenuBadge>{item.badge}</SidebarMenuBadge> : null}
    </SidebarMenuItem>
  );
}

// Vercel's way: the sidebar is one flat list. A group is a row that swaps the list for its own pages, with a
// row back. It follows the current page until the user moves in or out; changing page drops that choice.
function Nav({ groups, active }: { groups: NavGroup[]; active?: NavItem }) {
  const pathname = useLocation().pathname;
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  // The group last left, so focus returns to its row.
  const [left, setLeft] = useState<string>();
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    setChosen(undefined);
    setLeft(undefined);
  }
  const drills = (g: NavGroup) => Boolean(g.label) && g.items.length > 1;
  const holding = groups.find((g) => drills(g) && g.items.some((i) => i === active))?.label ?? null;
  const open = groups.find((g) => g.label === (chosen === undefined ? holding : chosen));
  const row = (item: NavItem) => <Row key={item.to} item={item} current={item === active} />;
  return (
    <nav aria-label="Primary">
      <SidebarGroup>
        <SidebarMenu>
          {open ? (
            <>
              <SidebarMenuItem>
                <SidebarMenuButton
                  type="button"
                  autoFocus={chosen !== undefined}
                  aria-label={`Back from ${open.label}`}
                  onClick={() => {
                    setLeft(open.label);
                    setChosen(null);
                  }}
                  className="h-9 text-sm font-medium"
                >
                  <ChevronLeftIcon aria-hidden strokeWidth={1.5} />
                  <span>{open.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {open.items.map(row)}
            </>
          ) : (
            groups.map((g) =>
              drills(g) ? (
                <SidebarMenuItem key={g.label}>
                  <SidebarMenuButton
                    type="button"
                    autoFocus={left === g.label}
                    isActive={g.items.some((i) => i === active)}
                    onClick={() => setChosen(g.label)}
                    className={ROW}
                  >
                    <SectionIcon label={g.label!} />
                    <span>{g.label}</span>
                    <ChevronRightIcon aria-hidden strokeWidth={1.5} className="ml-auto" />
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ) : (
                <Fragment key={g.label ?? "main"}>{g.items.map(row)}</Fragment>
              ),
            )
          )}
        </SidebarMenu>
      </SidebarGroup>
    </nav>
  );
}

function SectionIcon({ label }: { label: string }) {
  const Icon = SECTION_ICONS[label];
  return Icon ? <Icon strokeWidth={1.5} /> : null;
}

export function AppShell({
  nav,
  brand,
  find,
  clock,
  userMenu,
  children,
}: {
  nav: NavGroup[];
  brand: ReactNode;
  find: ReactNode;
  clock?: ReactNode;
  userMenu: ReactNode;
  children: ReactNode;
}) {
  const active = activeItem(nav, useLocation().pathname);
  // The last unlabelled group (Settings, Organization) sits at the foot of the sidebar, under the clock.
  const bottom = nav.length > 1 && !nav.at(-1)?.label ? nav.at(-1) : undefined;
  const main = bottom ? nav.slice(0, -1) : nav;
  const rows = (items: NavItem[]) => items.map((item) => <Row key={item.to} item={item} current={item === active} />);
  return (
    <>
      <a
        href="#console-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow-md"
      >
        Skip to content
      </a>
      <SidebarProvider>
        <CloseOnNavigate />
        <Panel>
          <SidebarHeader>
            {brand}
            {find}
          </SidebarHeader>
          <SidebarContent className="overflow-x-hidden">
            <Nav groups={main} active={active} />
          </SidebarContent>
          <SidebarFooter>
            {clock}
            {bottom ? <SidebarMenu>{rows(bottom.items)}</SidebarMenu> : null}
            {userMenu}
          </SidebarFooter>
          <SidebarRail />
        </Panel>
        <SidebarInset id="console-main" tabIndex={-1} className="focus:outline-none">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,72rem)_minmax(0,1fr)] [&>:not(header)]:col-start-2 [&>:not(header)]:min-w-0 [&>header]:col-span-full">
            {children}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </>
  );
}
