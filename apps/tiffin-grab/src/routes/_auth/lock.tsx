import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "next/navigation";

// Lock/unlock is folded into /login (PIN mode); this keeps old links working.
export const Route = createFileRoute("/_auth/lock")({
  beforeLoad: () => redirect("/login"),
});
