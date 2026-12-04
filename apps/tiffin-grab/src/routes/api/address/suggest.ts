import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/address/suggest/route";

export const Route = createFileRoute("/api/address/suggest")({ server: { handlers: { POST: ({ request }) => POST(request) } } });
