import { createFileRoute, redirect, useLocation, useRouter } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { onShellChange, shellCache } from "../components/shell/shell-cache";

// Console code loads only for signed-in visitors, so the login page ships none of it.
const ConsoleLayout = lazy(() => import("../components/console-layout"));

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ location, preload }) => {
    const shell = await shellCache.get(location.href, { preload });
    if (!shell) throw redirect({ to: "/login", search: { redirect: location.href } });
    if (!shell.user.passwordSet) throw redirect({ to: "/set-password" });
    // No organisation: only a super admin may stay, and only on the platform page.
    if (!shell.organization && !(shell.platformAdmin && location.pathname.startsWith("/admin"))) {
      throw redirect({ to: shell.platformAdmin ? "/admin" : "/no-organization" });
    }
    return { shell };
  },
  component: AppLayout,
});

function AppLayout() {
  const { shell } = Route.useRouteContext();
  const href = useLocation({ select: (l) => l.href });
  const router = useRouter();
  useEffect(() => {
    onShellChange(() => void router.invalidate());
    shellCache.seed(href, shell);
  }, []); // only the first load seeds; later loads fill the cache themselves
  return (
    <Suspense fallback={null}>
      <ConsoleLayout shell={shell} />
    </Suspense>
  );
}
