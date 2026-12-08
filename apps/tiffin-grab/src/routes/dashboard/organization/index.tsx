import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "next/navigation";

export const Route = createFileRoute("/dashboard/organization/")({
  beforeLoad: () => redirect("/dashboard/organization/overview"),
});
