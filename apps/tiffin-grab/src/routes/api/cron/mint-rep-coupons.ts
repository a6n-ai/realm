import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/cron/mint-rep-coupons/route";

export const Route = createFileRoute("/api/cron/mint-rep-coupons")({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
});
