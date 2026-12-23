import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/receipts/[orderId]/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/receipts/$orderId")({
  server: { handlers: { ANY: otherMethods("GET"), GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }) } },
});
