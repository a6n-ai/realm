import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/google-merchant/sync/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/google-merchant/sync")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
