import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/llms.txt/route";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/llms.txt")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
