// For tests that vi.mock("@/lib/web/navigation"): design-system and ui-sdk components read the router through
// NavigationProvider, so this adapter hands them that same mock.
import { NavigationProvider, type NavigationAdapter } from "@foundry/ui/navigation";
import { render as rtlRender, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "@/lib/web/navigation";

// A module-level constant, as NavigationProvider requires.
const adapter: NavigationAdapter = {
  Link: ({ href, prefetch: _p, replace: _r, scroll: _s, ...rest }) => <a href={href} {...rest} />,
  useRouter,
  usePathname,
  useSearchParams,
};

export const TestNavigation = ({ children }: { children: ReactNode }) => <NavigationProvider adapter={adapter}>{children}</NavigationProvider>;

export const render = (ui: ReactElement, options?: Omit<RenderOptions, "wrapper">) => rtlRender(ui, { ...options, wrapper: TestNavigation });
