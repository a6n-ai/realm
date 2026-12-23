import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/refer-card/[code]/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/refer-card/$code")({
  server: { handlers: { ANY: otherMethods("GET"), GET: ({ request, params }) => GET(request, { params: Promise.resolve({ code: params.code }) }) } },
});
