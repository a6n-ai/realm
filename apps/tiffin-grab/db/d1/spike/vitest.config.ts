import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Until the foundry branch d1-decimal is pushed and pinned, point at the worktree and keep one drizzle-orm copy.
const FOUNDRY = "/Users/lawbringr/IdeaProjects/a6n-ai/foundry/.claude/worktrees/d1-decimal/packages";
const APP = fileURLToPath(new URL("../../../", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: "@foundry/database/factory", replacement: `${FOUNDRY}/database/src/factory/index.ts` },
      { find: /^@foundry\/(address|delivery|wallet|storage|google-reviews)\/columns$/, replacement: `${FOUNDRY}/$1/src/columns.ts` },
      { find: /^drizzle-orm(\/.*)?$/, replacement: `${APP}node_modules/drizzle-orm$1` },
      { find: /^@\//, replacement: APP },
    ],
  },
  test: { include: ["db/d1/spike/**/*.test.ts"], testTimeout: 120_000, hookTimeout: 120_000, fileParallelism: false },
});
