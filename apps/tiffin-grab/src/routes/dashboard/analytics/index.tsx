import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";
import { loadAnalyticsIndex } from "../../../lib/analytics-pages.fns";

export const Route = createFileRoute("/dashboard/analytics/")({
  beforeLoad: async () => redirect(await loadAnalyticsIndex()),
});
