import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/integrations/clover/callback/route";

export const Route = createFileRoute("/api/integrations/clover/callback")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
});
