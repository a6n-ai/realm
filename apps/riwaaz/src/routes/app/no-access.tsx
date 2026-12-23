import { createFileRoute, redirect } from "@tanstack/react-router";
import { getShell } from "../../lib/auth/shell.fns";

export const Route = createFileRoute("/app/no-access")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (!shell) throw redirect({ to: "/app/login" });
    if (shell.organization) throw redirect({ to: "/app/staff" });
  },
  component: () => (
    <main className="mx-auto grid max-w-sm gap-2 p-6 pt-[20vh] text-center">
      <h1 className="text-xl font-semibold">No access yet</h1>
      <p className="text-muted-foreground">This account is not on the Ribbons &amp; Riwaaz team. Ask an owner to invite you.</p>
      <a href="/login" className="mx-auto underline underline-offset-4">Sign in with another account</a>
    </main>
  ),
});
