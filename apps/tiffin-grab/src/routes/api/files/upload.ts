import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/files/upload/route";

export const Route = createFileRoute("/api/files/upload")({ server: { handlers: { POST: ({ request }) => POST(request) } } });
