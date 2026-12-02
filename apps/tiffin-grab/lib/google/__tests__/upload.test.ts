import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { keyUpload, readKeyUpload } from "../upload";

// `next dev` logs every Server Function call with its arguments, through this formatter.
const { formatArgs } = createRequire(import.meta.url)("next/dist/server/dev/server-action-logger.js") as {
  formatArgs: (args: unknown[]) => string;
};

const secret = "-----BEGIN PRIVATE KEY----- very-secret";
const file = () => new File([secret], "key.json", { type: "application/json" });

describe("key upload", () => {
  it("keeps the key out of the dev server's action log", () => {
    expect(formatArgs([secret])).toContain("very-secret");
    expect(formatArgs([keyUpload(file())])).not.toContain("very-secret");
  });

  it("reads the file back on the server", async () => {
    await expect(readKeyUpload(keyUpload(file()))).resolves.toBe(secret);
  });

  it("refuses a call without a file, or with an oversized one", async () => {
    await expect(readKeyUpload(new FormData())).rejects.toThrow("Choose a key file");
    await expect(readKeyUpload("text" as unknown as FormData)).rejects.toThrow("Choose a key file");
    await expect(readKeyUpload(keyUpload(new File(["x".repeat(20_001)], "big.json")))).rejects.toThrow("too large");
  });
});
