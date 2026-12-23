import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/public/v1/referral/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/api/public/v1/referral")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
