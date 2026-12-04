import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/meta/events/route";

export const Route = createFileRoute("/api/meta/events")({ server: { handlers: { POST: ({ request }) => POST(request) } } });
