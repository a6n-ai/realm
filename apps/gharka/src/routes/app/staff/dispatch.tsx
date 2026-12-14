import { createFileRoute, Outlet } from "@tanstack/react-router";

// Each Dispatch page draws its own header.
export const Route = createFileRoute("/app/staff/dispatch")({ component: Outlet });
