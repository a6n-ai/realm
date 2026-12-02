import { describe, expect, it, vi } from "vitest";
import { setSizeImage, type ImageDeps } from "../merchant/image-save";

const make = (images: Record<string, string> = {}) => {
  const state = { images };
  const deps: ImageDeps = {
    onSale: async () => ["a", "b"],
    base: "/api/files",
    images: { get: async () => ({ ...state.images }), set: vi.fn(async (next: Record<string, string>) => void (state.images = next)) },
  };
  return { deps, state };
};
const URL_A = "/api/files/public/merchant/thali/thali.webp";

describe("setSizeImage", () => {
  it("saves the image of a size that is on sale", async () => {
    const { deps, state } = make({ b: "/api/files/public/merchant/y/y.webp" });
    await setSizeImage("a", URL_A, deps);
    expect(state.images).toEqual({ a: URL_A, b: "/api/files/public/merchant/y/y.webp" });
  });

  it("refuses a size that is not on sale", async () => {
    const { deps } = make();
    await expect(setSizeImage("zzz", URL_A, deps)).rejects.toThrow("not on sale");
    expect(deps.images.set).not.toHaveBeenCalled();
  });

  it("refuses an image that is not one of our uploads", async () => {
    const { deps } = make();
    await expect(setSizeImage("a", "https://evil.example/x.jpg", deps)).rejects.toThrow("Upload the image here first");
  });

  it("removes the image when given none, even for a size no longer on sale", async () => {
    const { deps, state } = make({ gone: URL_A });
    await setSizeImage("gone", null, deps);
    expect(state.images).toEqual({});
  });
});
