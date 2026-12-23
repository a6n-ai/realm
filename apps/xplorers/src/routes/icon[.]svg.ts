import { createFileRoute } from "@tanstack/react-router";
import icon from "@/app/icon.svg?raw";

// Next served app/icon.svg at /icon.svg; keep that URL.
export const Route = createFileRoute("/icon.svg")({
  server: {
    handlers: {
      GET: () => new Response(icon, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" } }),
    },
  },
});
