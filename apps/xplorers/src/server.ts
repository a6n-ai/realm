import handler from "@tanstack/react-start/server-entry";
import { withRequestContext } from "./worker-context";

const worker = {
  // One context per fetch, so every getCloudflareContext() in it sees the same ctx.
  fetch: async (request: Request) => {
    const response = await withRequestContext(request, async () => handler.fetch(request));
    // Some responses (redirects from fetch) carry immutable headers, so mark a copy.
    const marked = new Response(response.body, response);
    marked.headers.set("x-served-by", "xplorers-start");
    return marked;
  },
};

export default worker;
