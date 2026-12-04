import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/realtime/typing/route";

export const Route = createFileRoute("/api/realtime/typing")({ server: { handlers: { POST: ({ request }) => POST(request) } } });
