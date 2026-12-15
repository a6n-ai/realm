import { expect, test } from "vitest";
import { imageRef } from "../schemas";

const id = "V1StGXR8_Z5jdHi6B-myT";

test("an image is an https link or our own uploaded public path", () => {
  const ok = ["https://example.com/a.jpg", `/api/files/public/dishes/${id}/butter-chicken.webp`];
  for (const v of ok) expect(imageRef.safeParse(v).success).toBe(true);
  const bad = ["http://example.com/a.jpg", `/api/files/dishes/${id}/a.png`, `/api/files/public/dishes/${id}/../x.png`, "javascript:alert(1)"];
  for (const v of bad) expect(imageRef.safeParse(v).success).toBe(false);
});
