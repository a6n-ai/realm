import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryStorageProvider } from "@foundry/storage";
import { openD1 } from "@/db/d1/spike/harness";
import { securedFilesD1 } from "@/lib/files/files.d1";
import { uploadPaymentProofD1 } from "../payment-proof.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const png = (name: string) => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], name, { type: "image/png" });

describe("uploadPaymentProofD1", () => {
  it("stores the original and thumbnail under the payment's folder", async () => {
    const files = securedFilesD1(h.db, new MemoryStorageProvider());
    const proof = await uploadPaymentProofD1(h.db, "pay_1", png("shot.png"), png("t.png"), files);
    expect(proof?.path).toMatch(/^payments\/pay_1\/[\w-]+\/orig-shot\.png$/);
    expect(proof?.thumbPath).toMatch(/\/thumb-t\.png$/);
    expect((await files.get(proof!.path)).size).toBe(12);
  });

  it("returns null without a file, refuses a missing thumbnail and a non-image", async () => {
    const files = securedFilesD1(h.db, new MemoryStorageProvider());
    expect(await uploadPaymentProofD1(h.db, "pay_1", null, null, files)).toBeNull();
    await expect(uploadPaymentProofD1(h.db, "pay_1", png("a.png"), null, files)).rejects.toThrow(/thumbnail missing/);
    const text = new File(["hello"], "a.png", { type: "image/png" });
    await expect(uploadPaymentProofD1(h.db, "pay_1", text, png("t.png"), files)).rejects.toThrow(/Only PNG/);
  });
});
