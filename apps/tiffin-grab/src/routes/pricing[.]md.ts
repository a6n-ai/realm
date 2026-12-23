import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/pricing.md/route";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/pricing.md")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
