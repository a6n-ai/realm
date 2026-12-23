import { createFileRoute, redirect } from "@tanstack/react-router";
import { landingFor } from "../../lib/auth/redirect";
import { getShell } from "../../lib/auth/shell.fns";

export const Route = createFileRoute("/app/")({
  beforeLoad: async () => {
    const shell = await getShell();
    throw redirect({ to: shell ? landingFor(shell) : "/app/login" });
  },
});
