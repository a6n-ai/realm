import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/mint-rep-coupons/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/cron/mint-rep-coupons")({
  server: {
    handlers: {
      ANY: otherMethods("GET", "POST"),
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
