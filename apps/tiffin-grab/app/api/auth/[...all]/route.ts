import { toNextJsHandler } from "better-auth/next-js";
import { getAuthD1 } from "@/lib/auth/index.d1";

// Built on the first request: the D1 handle is not readable at module scope on Workers.
const handler = (method: "GET" | "POST") => (req: Request) => toNextJsHandler(getAuthD1())[method](req);
export const GET = handler("GET");
export const POST = handler("POST");
