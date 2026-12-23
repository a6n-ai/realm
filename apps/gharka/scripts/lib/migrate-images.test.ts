import { expect, test } from "vitest";
import { KEY, PUBLIC_IMAGE_PATH } from "../../src/lib/files/store";
import { sanitizeFilename as same } from "../../src/lib/files/store";
import { keyFor, sanitizeFilename, sniff, updateSql } from "./migrate-images";

test("keys match what the serve route accepts and the schemas store", () => {
  for (const area of ["dishes", "plans", "promotions"]) {
    const key = keyFor(area, "Butter Chicken.JPG");
    expect(KEY.test(key)).toBe(true);
    expect(PUBLIC_IMAGE_PATH.test(`/api/files/${key}`)).toBe(true);
  }
});

test("only real images are recognised", () => {
  expect(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0]))?.ext).toBe("png");
  expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
  expect(sniff(new TextEncoder().encode("<html>"))).toBeNull();
});

test("the update is guarded by the old link and escapes quotes", () => {
  expect(updateSql({ table: "dishes", column: "image" }, "dsh_1", "https://x/it's.png", "/api/files/p.png")).toBe(
    "UPDATE dishes SET image = '/api/files/p.png' WHERE id = 'dsh_1' AND image = 'https://x/it''s.png'",
  );
});

test("the script sanitises names as the upload route does", () => {
  for (const n of ["Butter Chicken.JPG", "..", "  ", "a__b--c.png", "naïve café.webp"]) expect(sanitizeFilename(n)).toBe(same(n));
});
