import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/realtime/token/route";

export const Route = createFileRoute("/api/realtime/token")({ server: { handlers: { GET: ({ request }) => GET(request) } } });
