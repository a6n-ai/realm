import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { AuthCard, appAuthUi } from "../../components/auth/auth-kit";
import { authClient } from "../../lib/auth/client";
import { getShell } from "../../lib/auth/shell.fns";

export const Route = createFileRoute("/app/home")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (!shell) throw redirect({ to: "/app/login" });
    if (shell.organization) throw redirect({ to: "/app/staff" });
    return { user: shell.user };
  },
  component: HomePage,
});

function HomePage() {
  const { user } = Route.useRouteContext();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const Button = appAuthUi.Button!;

  async function signOut() {
    setError(null);
    setPending(true);
    const res = await authClient.signOut().catch(() => ({ error: true }));
    if (res.error) {
      setPending(false);
      return setError("Could not sign out. Try again.");
    }
    await router.navigate({ to: "/app/login" });
  }

  return (
    <AuthCard title={user.name} text="Placeholder page. There is nothing here yet.">
      <div data-page="app-home" className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button variant="outline" pending={pending} onClick={signOut}>
          Sign out
        </Button>
      </div>
    </AuthCard>
  );
}
