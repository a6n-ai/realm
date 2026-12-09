import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/join/route";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/join")({ server: { handlers: { ANY: otherMethods("GET"), GET: ({ request }) => GET(request) } } });
