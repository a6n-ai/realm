import { describe, expect, it, vi } from "vitest";
import { setSizeImage, type ImageDeps } from "../merchant/image-save";

const make = () => {
  const save = vi.fn(async (_mealKey: string, _url: string | null) => {});
  const deps: ImageDeps = { onSale: async () => ["a", "b"], base: "/api/files", save };
  return { deps, save };
};
const URL_A = "/api/files/public/merchant/thali/thali.webp";

describe("setSizeImage", () => {
  it("saves the image on a size that is on sale", async () => {
    const { deps, save } = make();
    await setSizeImage("a", URL_A, deps);
    expect(save).toHaveBeenCalledWith("a", URL_A);
  });

  it("refuses a size that is not on sale", async () => {
    const { deps, save } = make();
    await expect(setSizeImage("zzz", URL_A, deps)).rejects.toThrow("not on sale");
    expect(save).not.toHaveBeenCalled();
  });

  it("refuses an image that is not one of our uploads", async () => {
    const { deps, save } = make();
    await expect(setSizeImage("a", "https://evil.example/x.jpg", deps)).rejects.toThrow("Upload the image here first");
    expect(save).not.toHaveBeenCalled();
  });

  it("removes the image when given none, even for a size no longer on sale", async () => {
    const { deps, save } = make();
    await setSizeImage("gone", null, deps);
    expect(save).toHaveBeenCalledWith("gone", null);
  });
});
