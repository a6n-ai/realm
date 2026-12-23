import { createFileRoute, redirect } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { getShell } from "../../lib/auth/shell.fns";
import { DEFAULT_RULES } from "../../lib/rules";
import { staffRulesFn } from "../../lib/settings/settings.fns";

// Console code loads only for staff, so the login page ships none of it.
const ConsoleLayout = lazy(() => import("../../components/console-layout"));

export const Route = createFileRoute("/app/staff")({
  // Runs on every load and navigation. Server functions still check their own actor.
  beforeLoad: async ({ location }) => {
    const shell = await getShell();
    if (!shell) throw redirect({ to: "/app/login", search: { redirect: location.href } });
    // A customer has no organisation and may have no password, so this check comes first.
    if (!shell.organization) throw redirect({ to: "/app/home" });
    if (!shell.user.passwordSet) throw redirect({ to: "/app/set-password" });
    return { shell, rules: (await staffRulesFn()) ?? DEFAULT_RULES };
  },
  component: () => {
    const { shell, rules } = Route.useRouteContext();
    return (
      <Suspense fallback={null}>
        <ConsoleLayout shell={shell} rules={rules} />
      </Suspense>
    );
  },
});
