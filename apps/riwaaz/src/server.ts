import handler from "@tanstack/react-start/server-entry";
import { refusedOnPublicHost } from "./lib/hosts";

export default {
  fetch(request: Request) {
    // Staff pages and password sign-in exist on the app host only.
    if (refusedOnPublicHost(new URL(request.url))) return new Response("Not found", { status: 404 });
    return handler.fetch(request);
  },
};
