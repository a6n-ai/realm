import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PLUGIN_METAS } from "@/lib/plugins";
import { merchantImageUrl } from "../merchant/images";

describe("merchantImageUrl", () => {
  it("accepts the URL the upload route returns for a merchant image", () => {
    // Public files are stored under public/<prefix>/<id>/<name>.
    for (const [url, base] of [
      ["/api/files/public/merchant/V1_a-b/meal.jpg", "/api/files"],
      ["https://files.example.test/public/merchant/V1_a-b/meal.jpg", "https://files.example.test"],
    ]) expect(merchantImageUrl(url, base)).toBe(url);
  });

  it.each([
    "https://evil.example/meal.jpg",
    "/api/files/public/proofs/abc/receipt.jpg",
    "/api/files/public/merchant/../proofs/receipt.jpg",
    "/api/files/public/merchant/abc/meal.jpg?ak=1",
    "/api/files/merchant/abc/meal.jpg",
    "",
  ])("refuses %s", (url) => {
    expect(() => merchantImageUrl(url, "/api/files")).toThrow("Upload the image here first");
  });
});

describe("Merchant Center plugin", () => {
  it("is registered in the Google family under its config key", () => {
    expect(PLUGIN_METAS.find((m) => m.id === "googleMerchant")).toMatchObject({ family: "Google", settingsHref: "/dashboard/settings/google-merchant" });
  });

  it("keeps ReUI out of its settings page", () => {
    const dir = fileURLToPath(new URL("../../../app/(dashboard)/dashboard/settings/google-merchant/", import.meta.url));
    expect(readdirSync(dir).filter((f) => /@\/components\/(reui|ui)\//.test(readFileSync(dir + f, "utf8")))).toEqual([]);
  });
});
