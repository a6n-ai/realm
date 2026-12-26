import { createFileRoute, redirect, useLocation, useRouter } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { onStaffChange, staffCache } from "../../components/shell/staff-context";
import { DEFAULT_RULES } from "../../lib/rules";

// Console code loads only for staff, so the login page ships none of it.
const ConsoleLayout = lazy(() => import("../../components/console-layout"));

export const Route = createFileRoute("/app/staff")({
  // Runs on every load and navigation. Server functions still check their own actor.
  beforeLoad: async ({ location, preload }) => {
    const context = await staffCache.get(location.href, { preload });
    if (!context) throw redirect({ to: "/app/login", search: { redirect: location.href } });
    const { shell, rules } = context;
    // A customer has no organisation and may have no password, so this check comes first.
    if (!shell.organization) throw redirect({ to: "/app/home" });
    if (!shell.user.passwordSet) throw redirect({ to: "/app/set-password" });
    return { shell, rules: rules ?? DEFAULT_RULES };
  },
  component: StaffLayout,
});

function StaffLayout() {
  const { shell, rules } = Route.useRouteContext();
  const href = useLocation({ select: (l) => l.href });
  const router = useRouter();
  useEffect(() => {
    onStaffChange(() => void router.invalidate());
    // The first page came from the server with its session, so the first click needs no second lookup.
    staffCache.seed(href, { shell, rules });
  }, []);
  return (
    <Suspense fallback={null}>
      <ConsoleLayout shell={shell} rules={rules} />
    </Suspense>
  );
}
