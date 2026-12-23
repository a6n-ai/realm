import { createFileRoute } from "@tanstack/react-router";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/auth/$")({ server: { handlers: { ANY: otherMethods("GET", "POST"), GET: ({ request }) => GET(request), POST: ({ request }) => POST(request) } } });
