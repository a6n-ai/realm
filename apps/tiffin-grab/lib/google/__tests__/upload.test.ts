import { describe, expect, it } from "vitest";
import { keyUpload, readKeyUpload } from "../upload";

const secret = "-----BEGIN PRIVATE KEY----- very-secret";
const file = () => new File([secret], "key.json", { type: "application/json" });

describe("key upload", () => {
  it("reads the file back on the server", async () => {
    await expect(readKeyUpload(keyUpload(file()))).resolves.toBe(secret);
  });

  it("refuses a call without a file, or with an oversized one", async () => {
    await expect(readKeyUpload(new FormData())).rejects.toThrow("Choose a key file");
    await expect(readKeyUpload("text" as unknown as FormData)).rejects.toThrow("Choose a key file");
    await expect(readKeyUpload(keyUpload(new File(["x".repeat(20_001)], "big.json")))).rejects.toThrow("too large");
  });
});
