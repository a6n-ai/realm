import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/analytics/route";

export const Route = createFileRoute("/api/analytics")({ server: { handlers: { GET: ({ request }) => GET(request) } } });
