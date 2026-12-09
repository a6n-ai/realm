import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/discounts/query/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/discounts/query")({ server: { handlers: { ANY: otherMethods("POST"), POST: ({ request }) => POST(request) } } });
