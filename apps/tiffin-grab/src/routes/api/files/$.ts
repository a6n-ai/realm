import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/files/[...key]/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/files/$")({
  server: { handlers: { ANY: otherMethods("GET"), GET: ({ request, params }) => GET(request, { params: Promise.resolve({ key: (params._splat ?? "").split("/") }) }) } },
});
