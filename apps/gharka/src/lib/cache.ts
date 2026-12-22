import { createAppCaches } from "@foundry/commons";
import { env } from "cloudflare:workers";

// `sharedCache`: per-isolate LRU, then the CACHE KV namespace (survives deploys). The KV tier degrades to a miss when KV fails.
export const { sharedCache } = createAppCaches({ kv: () => env.CACHE });
