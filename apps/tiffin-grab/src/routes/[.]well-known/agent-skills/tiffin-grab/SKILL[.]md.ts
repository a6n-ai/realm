import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/.well-known/agent-skills/tiffin-grab/SKILL.md/route";
import { otherMethods } from "../../../../lib/other-methods";

export const Route = createFileRoute("/.well-known/agent-skills/tiffin-grab/SKILL.md")({
  server: {
    handlers: {
      ANY: otherMethods("GET"),
      GET: () => GET(),
    },
  },
});
