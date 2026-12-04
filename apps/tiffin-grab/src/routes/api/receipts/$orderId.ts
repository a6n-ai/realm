import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/receipts/[orderId]/route";

export const Route = createFileRoute("/api/receipts/$orderId")({
  server: { handlers: { GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }) } },
});
