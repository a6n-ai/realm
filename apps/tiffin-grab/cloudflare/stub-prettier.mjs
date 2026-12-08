// OpenNext inlines prettier into the middleware bundle, where its lazy `import("./index.mjs")` has no file and fails
// wrangler's bundling. Nothing calls prettier on Workers, so an empty module is enough.
import { mkdirSync, writeFileSync } from "node:fs";

mkdirSync(".open-next/middleware", { recursive: true });
writeFileSync(".open-next/middleware/index.mjs", "export {};\n");
