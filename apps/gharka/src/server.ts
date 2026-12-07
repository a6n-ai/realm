import handler from "@tanstack/react-start/server-entry";
import { refusedOnPublicHost } from "./lib/hosts";

export default {
  async fetch(request: Request) {
    if (refusedOnPublicHost(new URL(request.url))) return new Response("Not found", { status: 404 });
    return handler.fetch(request);
  },
};
