import { activeItem, type NavGroup, type NavItem } from "@foundry/console/nav";
import { ConsoleLink, useConsoleRouter } from "@foundry/console/router";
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
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@foundry/ui/sidebar";
import { ChevronRightIcon, type LucideIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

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
  const pathname = useConsoleRouter().usePathname();
  const { setOpenMobile } = useSidebar();
  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);
  return null;
}

const ROW = "h-9 text-sm text-muted-foreground hover:text-foreground data-active:font-medium data-active:text-foreground";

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

// A labelled group is one row that opens onto its pages, TiffinGrab's way. It follows the current page
// until the user opens or closes it; moving into it drops that choice.
function Section({ group, icon: Icon, active }: { group: NavGroup; icon?: LucideIcon; active?: NavItem }) {
  const holds = group.items.some((i) => i === active);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [held, setHeld] = useState(holds);
  if (held !== holds) {
    setHeld(holds);
    if (holds) setChosen(null);
  }
  const open = chosen ?? holds;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton type="button" isActive={holds} aria-expanded={open} onClick={() => setChosen(!open)} className={ROW}>
        {Icon ? <Icon strokeWidth={1.5} /> : null}
        <span>{group.label}</span>
        <ChevronRightIcon aria-hidden strokeWidth={1.5} className={`ml-auto transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
      </SidebarMenuButton>
      {open ? (
        <SidebarMenuSub className="mt-0.5">
          {group.items.map((item) => (
            <SidebarMenuSubItem key={item.to}>
              <SidebarMenuSubButton
                isActive={item === active}
                className="h-8 text-muted-foreground hover:text-foreground data-active:text-foreground [&>svg]:text-current"
                render={<ConsoleLink to={item.to} aria-current={item === active ? "page" : undefined} />}
              >
                {item.icon ? <item.icon strokeWidth={1.5} /> : null}
                <span>{item.label}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      ) : null}
    </SidebarMenuItem>
  );
}

export function AppShell({
  nav,
  sectionIcons,
  brand,
  find,
  clock,
  userMenu,
  children,
}: {
  nav: NavGroup[];
  sectionIcons: Record<string, LucideIcon>;
  brand: ReactNode;
  find: ReactNode;
  clock?: ReactNode;
  userMenu: ReactNode;
  children: ReactNode;
}) {
  const active = activeItem(nav, useConsoleRouter().usePathname());
  // The last unlabelled group (Settings, Organization) sits at the foot of the sidebar, under the clock.
  const bottom = nav.length > 1 && !nav.at(-1)?.label ? nav.at(-1) : undefined;
  const main = bottom ? nav.slice(0, -1) : nav;
  const sections = main.filter((g) => g.label);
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
            <nav aria-label="Primary">
              {main
                .filter((g) => !g.label)
                .map((g, i) => (
                  <SidebarGroup key={i}>
                    <SidebarMenu>{rows(g.items)}</SidebarMenu>
                  </SidebarGroup>
                ))}
              {sections.length ? (
                <SidebarGroup>
                  <SidebarSeparator />
                  <SidebarMenu>
                    {sections.map((g) => (
                      <Section key={g.label} group={g} icon={sectionIcons[g.label!]} active={active} />
                    ))}
                  </SidebarMenu>
                </SidebarGroup>
              ) : null}
            </nav>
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
