import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/address/resolve/route";

export const Route = createFileRoute("/api/address/resolve")({ server: { handlers: { POST: ({ request }) => POST(request) } } });
