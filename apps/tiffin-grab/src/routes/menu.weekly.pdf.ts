import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/(marketing)/menu/weekly/pdf/route";
import { otherMethods } from "../lib/other-methods";

export const Route = createFileRoute("/menu/weekly/pdf")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
