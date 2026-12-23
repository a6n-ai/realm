import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/notifications/route";
import { otherMethods } from "../../lib/other-methods";

export const Route = createFileRoute("/api/notifications")({
  server: { handlers: { ANY: otherMethods("GET", "POST"), GET: () => GET(), POST: ({ request }) => POST(request) } },
});
