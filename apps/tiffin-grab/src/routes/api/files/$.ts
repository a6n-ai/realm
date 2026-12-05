import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/files/[...key]/route";

export const Route = createFileRoute("/api/files/$")({
  server: { handlers: { GET: ({ request, params }) => GET(request, { params: Promise.resolve({ key: (params._splat ?? "").split("/") }) }) } },
});
