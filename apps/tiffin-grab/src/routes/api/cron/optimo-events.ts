import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/cron/optimo-events/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/cron/optimo-events")({
  server: {
    handlers: {
      ANY: otherMethods("POST"),
      POST: ({ request }) => POST(request),
    },
  },
});
